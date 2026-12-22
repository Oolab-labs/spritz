'use strict';
// rc.19 audit #5 (measured on the LG 2026-12-08): after the Mac app restarted, the TV took about 45 s to
// reconnect although it remembered the Mac's address. One failed probe of that address started a sweep
// of the TV's own /24 plus four "common" /24s (192.168.1. a second time), 900 ms per silent host, and the
// remembered address was never tried again until the whole sweep had finished.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const code = source.slice(source.indexOf('var COMMON_SUBNETS'), source.indexOf('/* ---- Screens before a film plays'));

/* A fake clock and network. Silent hosts fail after the probe timeout; `answers(ip, now)` decides
 * whether a probe sent at that moment succeeds. */
function world({ remembered = null, self = null, answers = () => false, latency = () => 5 }) {
  let now = 0, seq = 0;
  const timers = [];
  const probes = [];
  const counts = {};
  const ctx = { macNameText: () => null, strangers: {},
    PROBE_CONCURRENCY: 24, HOST_KEY: 'spritz.host', connectAttempt: 1,
    say() {},
    localStorage: { getItem: () => remembered },
    setTimeout(fn, ms) { const t = { at: now + (ms || 0), fn, id: ++seq }; timers.push(t); return t.id; },
    clearTimeout(id) { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); },
    setInterval(fn, ms) { const t = { at: now + ms, fn, id: ++seq, every: ms }; timers.push(t); return t.id; },
    clearInterval(id) { ctx.clearTimeout(id); },
    ownAddress(done) { ctx.setTimeout(() => done(self), 0); },
    probe(ip, ok, fail, timeoutMs) {
      counts[ip] = (counts[ip] || 0) + 1;
      probes.push({ ip, at: now, timeoutMs });
      const limit = timeoutMs || 900, lag = latency(ip, now);
      const good = answers(ip, now) && lag <= limit;   // a slow answer past the timeout is an abort
      ctx.setTimeout(() => (good ? ok(ip, 8090) : fail()), good ? lag : limit);
    },
  };
  vm.createContext(ctx);
  vm.runInContext(code + '\nthis.host = host;', ctx);
  return {
    ctx, probes,
    run(limitMs) {
      while (timers.length) {
        timers.sort((a, b) => a.at - b.at || a.id - b.id);
        const t = timers.shift();
        if (t.at > limitMs) break;
        now = t.at;
        if (t.every) timers.push({ ...t, at: now + t.every });
        t.fn();
      }
      return now;
    },
    get now() { return now; },
  };
}

// The Mac app finishes starting 3 s after the TV's first probe: as measured, the sweep has passed .6 by then.
const MAC_UP = 3000;

test('a remembered Mac that comes back during the sweep is reconnected within seconds', () => {
  const MAC = '192.168.1.6';
  const w = world({ remembered: MAC, self: '192.168.1.50', answers: (ip, t) => ip === MAC && t >= MAC_UP });
  let found = null, at = null;
  w.ctx.host((h) => { if (found === null) { found = h; at = w.now; } });
  w.run(120000);
  assert.equal(found, MAC);
  assert.ok(at <= 6000, `reconnected after ${at} ms; the remembered host was not re-probed during the sweep`);
});

test('once the Mac is found, the sweep stops probing', () => {
  const MAC = '192.168.1.6';
  const w = world({ remembered: MAC, self: '192.168.1.50', answers: (ip, t) => ip === MAC && t >= MAC_UP });
  let at = null, calls = 0;
  w.ctx.host(() => { calls++; if (at === null) at = w.now; });
  w.run(120000);
  assert.equal(calls, 1, 'done called more than once');
  assert.equal(w.probes.filter(p => p.at > at).length, 0, 'probes kept going after the Mac was found');
});

test('the TV\'s own /24 is not swept a second time as a "common" subnet', () => {
  const w = world({ self: '192.168.1.50' });
  let result;
  w.ctx.host((h) => { result = h; });
  w.run(10 * 60 * 1000);
  assert.equal(result, null);
  const sweptTimes = w.probes.filter(p => p.ip === '192.168.1.77').length;
  assert.equal(sweptTimes, 1, '192.168.1.0/24 was swept twice');
});

// rc.19 hardware pass (2026-12-09, TV network log): while the sweep keeps 24 probes in flight, the TV's
// re-ask of the remembered Mac took 500 ms to over 900 ms, and most hit the 900 ms probe timeout with the
// Mac up. Reconnect then waited for the whole sweep and the retry backoff: 27.6 s, the Mac up at 0.5 s.
test('a remembered Mac that answers slowly under sweep load is still found within seconds', () => {
  const MAC = '192.168.1.6';
  const w = world({ remembered: MAC, self: '192.168.1.50',
    answers: (ip, t) => ip === MAC && t >= MAC_UP, latency: (ip) => (ip === MAC ? 1500 : 5) });
  let found = null, at = null;
  w.ctx.host((h) => { if (found === null) { found = h; at = w.now; } });
  w.run(120000);
  assert.equal(found, MAC);
  assert.ok(at <= 8000, `reconnected after ${at} ms; slow answers from the remembered Mac were timed out`);
});

test('re-asks of the remembered Mac never overlap', () => {
  const MAC = '192.168.1.6';
  const w = world({ remembered: MAC, self: '192.168.1.50', answers: () => false, latency: () => 5 });
  w.ctx.host(() => {});
  w.run(60000);
  const asks = w.probes.filter((p) => p.ip === MAC);
  for (let i = 1; i < asks.length; i++) {
    const prevEnd = asks[i - 1].at + (asks[i - 1].timeoutMs || 900);
    assert.ok(asks[i].at >= prevEnd, `ask ${i} at ${asks[i].at} ms overlaps the previous one (ends ${prevEnd} ms)`);
  }
});

// rc.19 hardware pass (2026-12-09): with the TV's own address known (192.168.1.x), it went on to sweep 192.168.0.,
// 10.0.0. and 10.0.1. While it probed those off-network /24s, nothing on its own network answered it, not even a
// control server on the Mac that was up throughout (1.5 s timeouts), so a Mac that came back waited ~9 s more.
test('with its own address known, the TV sweeps only its own /24', () => {
  const w = world({ remembered: '192.168.1.6', self: '192.168.1.50' });
  let result = 'pending';
  w.ctx.host((h) => { result = h; });
  w.run(10 * 60 * 1000);
  assert.equal(result, null);
  const off = w.probes.filter((p) => !p.ip.startsWith('192.168.1.'));
  assert.deepEqual(off.map((p) => p.ip).slice(0, 3), [], 'probed off its own network');
});

test('without its own address, the TV still tries the common home subnets', () => {
  const w = world({ self: null });
  let result = 'pending';
  w.ctx.host((h) => { result = h; });
  w.run(10 * 60 * 1000);
  assert.equal(result, null);
  for (const base of ['192.168.1.', '192.168.0.', '10.0.0.', '10.0.1.']) {
    assert.ok(w.probes.some((p) => p.ip.startsWith(base)), base + ' was not swept');
  }
});
