'use strict';
// The discovery port was taken when Spritz started, for example by the previous copy still closing. The beacon logged
// that once and gave up, so a TV that searched could not find this Mac until Spritz was started again. Now it keeps
// trying until it gets the port or the service stops. Real sockets, on a free port the test picks.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), http = require('http'), net = require('net'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const createReceiverService = require('../src/main/receiver-service');

const RETRY = 20;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn) => {
  for (let i = 0; i < 300; i++) { if (await fn()) return; await wait(10); }
  throw new Error('timed out waiting for ' + what);
};
// Another program on the port. null when it cannot have it.
const take = (port) => new Promise((resolve) => {
  const s = net.createServer(() => {}); s.on('error', () => resolve(null)); s.listen(port, '0.0.0.0', () => resolve(s));
});
const release = (s) => new Promise((r) => s.close(r));
// Below the range systems hand out by themselves, so nothing else picks the same one while the test runs.
const takeAny = async () => { for (;;) { const s = await take(20000 + Math.floor(Math.random() * 10000)); if (s) return s; } };
// What a searching TV gets from the port: Spritz's answer, or null.
const hello = (port) => new Promise((resolve) => {
  http.get({ host: '127.0.0.1', port, path: '/spritz/hello', agent: false }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve(JSON.parse(b))); }).on('error', () => resolve(null));
});

// A few callbacks from now. Listening takes several, so this lands before the port is asked for, after that has failed but
// before the beacon hears of it, or later.
const inTicks = (n, fn) => new Promise((r) => { const step = () => { if (n-- > 0) process.nextTick(step); else r(fn()); }; step(); });

async function busy(t, fn) {
  const made = [], create = http.createServer; // every beacon made, so a run that fails leaves none behind either
  t.mock.method(http, 'createServer', (...a) => { made.push(create(...a)); return made.at(-1); });
  const other = await takeAny(), port = other.address().port, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-busy-')), logs = [];
  const mac = createReceiverService({ storePath: path.join(dir, 'r.json'), lan: { onServer: () => () => {}, serverPort: () => 4321 },
    beaconPort: port, beaconRetryMs: RETRY, onLog: (m) => { if (/beacon/.test(m)) logs.push(m); } });
  try { await fn({ mac, port, logs, made, other, refused: () => until('the port refused', () => logs.length > 0) }); } finally {
    mac.stop(); made.forEach((s) => s.close()); if (other.listening) await release(other);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
// The service is stopped: nothing answers on the port, now or a few tries later, and anyone can have it.
async function gone(port) {
  await wait(RETRY * 6);
  assert.equal(await hello(port), null, 'a stopped service still answers');
  const s = await take(port); assert.ok(s, 'the port is still taken'); await release(s);
}

test('the port comes free while Spritz runs: TVs can find it, and the log says so once', async (t) => {
  await busy(t, async ({ mac, port, logs, other, refused }) => {
    mac.start(); await refused(); await wait(RETRY * 6);
    await release(other);
    await until('the beacon', () => hello(port));
    assert.equal((await hello(port)).port, 4321);
    assert.equal(logs.length, 2, logs.join(' | '));
    assert.match(logs[0], /could not listen/); assert.match(logs[1], new RegExp('on port ' + port + '$'));
    mac.stop(); await gone(port);
  });
});

test('stopped while it waits: it does not take the port afterwards', async (t) => {
  await busy(t, async ({ mac, port, other, refused }) => {
    mac.start(); await refused(); mac.stop();
    await release(other); await gone(port);
  });
});

test('stopped and started again while it waits: one listener, which the next stop closes', async (t) => {
  await busy(t, async ({ mac, port, made, other, refused }) => {
    mac.start(); await refused(); mac.stop(); mac.start();
    await release(other); await until('the beacon', () => hello(port)); await wait(RETRY * 6);
    assert.equal(made.filter((s) => s.listening).length, 1);
    mac.stop(); await gone(port);
  });
});

for (const [port, taken] of [['taken', true], ['free', false]]) {
  test('a stop or a restart at any moment while the port is ' + port + ': no listener and no further try is left', async (t) => {
    await busy(t, async ({ mac, port, other }) => {
      if (!taken) await release(other);
      for (let n = 0; n < 6; n++) {
        mac.start(); await inTicks(n, () => mac.stop());
        mac.start(); await inTicks(n, () => { mac.stop(); mac.start(); }); await inTicks(n, () => mac.stop());
      }
      if (taken) await release(other);
      await gone(port);
      mac.start(); await until('the beacon', () => hello(port));
      mac.stop(); await gone(port);
    });
  });
}

test('an error on a beacon that was already answering: it comes back, and stop still closes it', async (t) => {
  await busy(t, async ({ mac, port, made, other }) => {
    await release(other);
    mac.start(); await until('the beacon', () => hello(port));
    made[0].emit('error', new Error('accept EMFILE')); // as Node reports a connection it could not take
    await wait(RETRY * 6); await until('the beacon again', () => hello(port));
    mac.stop(); await gone(port);
  });
});

test('a beacon that is waiting does not keep Spritz from quitting', async (t) => {
  await busy(t, async ({ port }) => {
    const child = spawn(process.execPath, ['-e', `
      const mac = require(${JSON.stringify(require.resolve('../src/main/receiver-service'))})({ storePath: ${JSON.stringify(path.join(os.tmpdir(), 'spritz-no-such', 'r.json'))},
        lan: { onServer: () => () => {} }, beaconPort: ${port}, beaconRetryMs: 600000, onLog: (m) => { if (/could not listen/.test(m)) console.log('waiting'); } });
      mac.start();`], { stdio: ['ignore', 'pipe', 'inherit'] });
    let said = ''; child.stdout.on('data', (c) => { said += c; });
    const late = setTimeout(() => child.kill('SIGKILL'), 15000);
    const code = await new Promise((r) => child.on('close', r)); clearTimeout(late);
    assert.equal(said.trim(), 'waiting'); assert.equal(code, 0, 'it had to be killed');
  });
});
