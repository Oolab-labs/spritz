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
function world({ remembered = null, self = null, answers = () => false }) {
  let now = 0, seq = 0;
  const timers = [];
  const probes = [];
  const counts = {};
  const ctx = {
    PROBE_CONCURRENCY: 24, HOST_KEY: 'spritz.host',
    say() {},
    localStorage: { getItem: () => remembered },
    setTimeout(fn, ms) { const t = { at: now + (ms || 0), fn, id: ++seq }; timers.push(t); return t.id; },
    clearTimeout(id) { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); },
    setInterval(fn, ms) { const t = { at: now + ms, fn, id: ++seq, every: ms }; timers.push(t); return t.id; },
    clearInterval(id) { ctx.clearTimeout(id); },
    ownAddress(done) { ctx.setTimeout(() => done(self), 0); },
    probe(ip, ok, fail) {
      counts[ip] = (counts[ip] || 0) + 1;
      probes.push({ ip, at: now });
      const good = answers(ip, now);
      ctx.setTimeout(() => (good ? ok(ip, 8090) : fail()), good ? 5 : 900);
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
