'use strict';
// Found by reading, 2026-12-09: scrub twice during a Chromecast MKV cast, the second seek landing while the
// first re-cast's LOAD is still in its handshake. cast.js bumps its generation on every load(), and a
// superseded load never calls back, so recastMkv's subGuard.begin() for the first re-cast was never matched
// by an end(). The guard then stayed shut for the rest of the app session, and adoptReceiverSub dropped
// every subtitle pick made on the TV remote: the TV kept showing the empty WebVTT stub.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { createSettleGuard } = require('../src/main/settle-guard');
const source = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function harness() {
  const clock = { t: 1000 };
  const loads = []; // every cast.load the code made, with its callback
  const ctx = {
    subGuard: createSettleGuard(() => clock.t),
    castMkv: { host: 'tv', input: 'in.mkv', caps: {}, audioTrack: 0, burnSub: null, subDelay: 0, menuSubs: [], subPick: -1 },
    castEngine: 'chromecast', loadGen: 1, externalSubs: [], lastCastTitle: 't', lastIdleReason: null,
    cast: { connectedHost: () => 'tv', load: (host, media, cb) => loads.push(cb), setTrack() {} },
    lan: { serveMkv: (input, opts, cb) => cb('http://mac/mkv/x', [], [], 0, 100, []), castMime: () => 'video/mp4' },
    send() {}, resumeLocalFromChromecast() {}
  };
  vm.createContext(ctx);
  vm.runInContext(slice('function recastMkv(', '// Re-establish a cast whose stream died'), ctx);
  return { ctx, clock, loads };
}

test('a re-cast superseded by a newer one does not keep the subtitle guard shut forever', () => {
  const h = harness();
  vm.runInContext('recastMkv(10)', h.ctx);   // first seek: its LOAD is still in the handshake...
  vm.runInContext('recastMkv(20)', h.ctx);   // ...when the second seek replaces it. cast.js never answers the first.
  assert.equal(h.loads.length, 2);
  h.loads[1](null);                          // the newer LOAD succeeds
  assert.equal(h.ctx.subGuard.active(), true, 'still settling just after the load');
  h.clock.t += 5000;
  assert.equal(h.ctx.subGuard.active(), false, 'once the newest re-cast has settled, the TV remote is heard again');
});

test('a re-cast that is not superseded still holds the guard while its LOAD is pending', () => {
  const h = harness();
  vm.runInContext('recastMkv(10)', h.ctx);
  h.clock.t += 60000;
  assert.equal(h.ctx.subGuard.active(), true, 'a slow LOAD stays guarded however long it takes');
  h.loads[0](null);
  h.clock.t += 5000;
  assert.equal(h.ctx.subGuard.active(), false);
});

test('a newer re-cast that fails before its LOAD does not release an older LOAD still pending', () => {
  const h = harness();
  vm.runInContext('recastMkv(10)', h.ctx);  // LOAD pending
  h.ctx.lan.serveMkv = (input, opts, cb) => cb(null); // the next rebuild's probe fails, no LOAD is sent
  vm.runInContext('recastMkv(20)', h.ctx);
  assert.equal(h.ctx.subGuard.active(), true, 'the first LOAD has not been replaced, so it is still in flight');
});
