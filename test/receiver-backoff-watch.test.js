'use strict';
// rc.19 hardware pass (2026-12-09): after the Mac had been gone 2 minutes the TV took 8-13 s to reconnect. When a
// search finds nothing the TV waits out a backoff of up to 15 s and asks nobody in that time, though it remembers
// the Mac. While it waits, it now re-asks the remembered Mac every few seconds.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const start = source.indexOf('function watchRemembered(');
assert.ok(start > 0, 'watchRemembered() not found');
const code = source.slice(start, source.indexOf('\n}\n', start) + 3);

function world({ remembered, upAt }) {
  let now = 0, seq = 0; const timers = []; const asks = [];
  const ctx = {
    RECHECK_MS: 3000, REMEMBERED_TIMEOUT_MS: 2500, HOST_KEY: 'spritz.host', connectAttempt: 1, retryTimer: 99, connects: [],
    localStorage: { getItem: () => remembered },
    setInterval(fn, ms) { const t = { at: now + ms, fn, id: ++seq, every: ms }; timers.push(t); return t.id; },
    clearInterval(id) { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); },
    setTimeout(fn, ms) { const t = { at: now + ms, fn, id: ++seq }; timers.push(t); return t.id; },
    clearTimeout(id) { ctx.clearInterval(id); },
    probe(ip, ok, fail) { asks.push(now); const good = now >= upAt; ctx.setTimeout(() => (good ? ok(ip, 8090) : fail()), good ? 20 : 2500); },
  };
  ctx.connect = () => { ctx.connects.push(now); ctx.connectAttempt++; };
  vm.createContext(ctx); vm.runInContext(code + '\nthis.watchRemembered = watchRemembered;', ctx);
  return { ctx, asks, run(limit) { while (timers.length) { timers.sort((a, b) => a.at - b.at || a.id - b.id); const t = timers.shift(); if (t.at > limit) break; now = t.at; if (t.every) timers.push({ ...t, at: now + t.every }); t.fn(); } } };
}

test('a remembered Mac that comes back during the backoff is connected within seconds', () => {
  const w = world({ remembered: '192.168.1.6', upAt: 4000 });
  w.ctx.watchRemembered();
  w.run(15000);
  assert.equal(w.ctx.connects.length, 1, 'connect() was not called while waiting');
  assert.ok(w.ctx.connects[0] <= 7000, `connected at ${w.ctx.connects[0]} ms`);
});

test('the watch stops once anything else starts a connect', () => {
  const w = world({ remembered: '192.168.1.6', upAt: Infinity });
  w.ctx.watchRemembered();
  w.run(4000);
  w.ctx.connectAttempt++;                       // the backoff timer fired connect()
  const before = w.asks.length;
  w.run(30000);
  assert.equal(w.asks.length, before, 'kept asking after a new connect began');
});

test('without a remembered Mac, nothing is watched', () => {
  const w = world({ remembered: null, upAt: 0 });
  w.ctx.watchRemembered();
  w.run(15000);
  assert.equal(w.asks.length, 0);
});
