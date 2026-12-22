'use strict';
// rc.19 stability hunt (2026-12-09): 'Search again' or a typed address calls connect() while the retry's sweep is
// still running. connect() discarded the old sweep's answer but never stopped it, so every press added another
// 254-host sweep at 24 probes in flight (plus a 3 s re-ask of the remembered Mac) — the probe load that, on the LG,
// slowed a returning Mac. A sweep whose connect attempt has been replaced now stops starting probes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
function fn(name) {
  const start = source.indexOf('function ' + name + '(');
  assert.ok(start > 0, name + '() not found');
  return source.slice(start, source.indexOf('\n}\n', start) + 3);
}
const code = fn('sweep') + fn('host');

function world({ remembered = null, ownIp = '192.168.1.20', macAt = null } = {}) {
  let now = 0, seq = 0; const timers = []; const probes = []; const results = [];
  const ctx = { macNameText: () => null, strangers: {},
    PROBE_CONCURRENCY: 24, RECHECK_MS: 3000, REMEMBERED_TIMEOUT_MS: 2500, HOST_KEY: 'spritz.host',
    COMMON_SUBNETS: ['192.168.1.', '192.168.0.', '10.0.0.', '10.0.1.'], connectAttempt: 1,
    say() {},
    localStorage: { getItem: () => remembered },
    ownAddress(done) { ctx.setTimeout(() => done(ownIp), 10); },
    setInterval(f, ms) { const t = { at: now + ms, fn: f, id: ++seq, every: ms }; timers.push(t); return t.id; },
    clearInterval(id) { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); },
    setTimeout(f, ms) { const t = { at: now + ms, fn: f, id: ++seq }; timers.push(t); return t.id; },
    clearTimeout(id) { ctx.clearInterval(id); },
    probe(ip, ok, fail) { probes.push({ ip, at: now }); const good = ip === macAt; ctx.setTimeout(() => (good ? ok(ip, 8090) : fail()), good ? 20 : 800); },
  };
  vm.createContext(ctx); vm.runInContext(code + '\nthis.host = host;', ctx);
  return {
    ctx, probes, results, timers,
    start() { ctx.host((h, port) => results.push({ h, port, at: now })); },
    run(limit) { while (timers.length) { timers.sort((a, b) => a.at - b.at || a.id - b.id); if (timers[0].at > limit) break; const t = timers.shift(); now = t.at; if (t.every) timers.push({ ...t, at: now + t.every }); t.fn(); } now = Math.max(now, limit); },
  };
}

test('a sweep whose connect attempt was replaced starts no more probes', () => {
  const w = world();
  w.start();
  w.run(2000);                                   // mid-sweep: some probes done, 24 in flight
  const before = w.probes.length;
  assert.ok(before > 24 && before < 254, `sweep not mid-run: ${before} probes`);
  w.ctx.connectAttempt++;                        // 'Search again' / a typed address called connect()
  w.run(120000);
  assert.equal(w.probes.length, before, `superseded sweep went on to ${w.probes.length} probes`);
});

test('a superseded search stops re-asking the remembered Mac and leaves no timer running', () => {
  const w = world({ remembered: '192.168.1.6' });
  w.start();
  w.run(5000);
  w.ctx.connectAttempt++;
  const before = w.probes.length;
  w.run(600000);
  assert.equal(w.probes.length, before, 'kept probing after a new connect began');
  assert.equal(w.timers.length, 0, 'a recheck interval was left running');
});

test('without a known own address, the common-subnet chain stops when superseded', () => {
  const w = world({ ownIp: null });
  w.start();
  w.run(2000);
  w.ctx.connectAttempt++;
  const before = w.probes.length;
  w.run(600000);
  assert.equal(w.probes.length, before);
});

test('a search that is not replaced still finds the Mac', () => {
  const w = world({ macAt: '192.168.1.200' });
  w.start();
  w.run(120000);
  assert.deepEqual(w.results.map((r) => r.h), ['192.168.1.200']);
});
