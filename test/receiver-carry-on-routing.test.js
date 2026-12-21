'use strict';
// Review of 2026-12-15 (bugs 1, 2, 10). The carry-on tests stubbed routeSource, so they missed that the real one
// clears receiverAdvanceId on any open that is not an auto-next: Resume / Start over / Play on the TV's card opened
// the film on the Mac. These run the real lines from renderer.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const withTvRequest = require('./helpers/tv-request-ctx');
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');

function slice(from, to) { const i = src.indexOf(from); assert.ok(i >= 0, from); return src.slice(i, src.indexOf(to, i) + to.length); }
// routeSource's own "a manual open cancels any pending hand-off" line, as it is in renderer.js.
const rs = src.slice(src.indexOf('function routeSource('), src.indexOf('function routeSource(') + 4000);
const clearLine = rs.split('\n').find((l) => /receiverAdvanceId = null/.test(l)).trim();

function answer(extra) {
  const calls = [];
  const ctx = Object.assign({
    st: { paused: true, ended: false, currentTime: 0 }, engine: 'mpv', currentKey: null, activeReceiver: null,
    receiverAdvanceId: null, castAdvanceHost: null, dlnaAdvanceRef: null, airplayAdvance: false, tvAdvance: null,
    receiverTargets: [{ id: 'lg-1', name: 'LG', status: 'online' }],
    SpritzEpisodeKey: require('../src/renderer/episode-key'),
    playOnReceiver: (r, o) => calls.push(['play', r.id, o]),
    soda: { player: { pause: () => calls.push(['pause']) } },
    toast: (t) => calls.push(['toast', t])
  }, extra || {});
  ctx.routeSource = (s, fromQueue, opts) => { calls.push(['open', s]); ctx.__opts = opts; ctx.__q = fromQueue;
    vm.runInContext('(function (opts, fromQueue) { if (!fromQueue) { ' + clearLine + ' } })(__opts, __q)', ctx); };
  vm.createContext(withTvRequest(ctx));
  vm.runInContext(slice('function tvFilmBusy(', '\n}\n') + slice('function carryOnFromTv(', '\n}\n') + '\nthis.carryOnFromTv = carryOnFromTv;', ctx);
  return { ctx, calls };
}

test('Resume on the TV keeps the hand-off to that TV through the real open', () => {
  const { ctx, calls } = answer();
  ctx.carryOnFromTv({ receiverId: 'lg-1', key: '/films/F.mkv', title: 'F', resume: true });
  assert.equal(calls[0][0], 'open');
  assert.equal(ctx.receiverAdvanceId, 'lg-1', 'once the film loads, continueOnReceiver sends it to the TV');
});

test('a Mac casting elsewhere is busy: the TV does not replace an AirPlay, Cast or DLNA film', () => {
  for (const engine of ['airplay', 'chromecast', 'dlna']) {
    const { ctx, calls } = answer({ engine, currentKey: '/films/Other.mkv' });
    ctx.st.paused = true;
    ctx.carryOnFromTv({ receiverId: 'lg-1', key: '/films/F.mkv', title: 'F', resume: true });
    assert.deepEqual(calls.map((c) => c[0]), ['toast'], engine);
    assert.equal(ctx.receiverAdvanceId, null, engine);
  }
});

test('the hand-off after loading goes only to the file that loaded', async () => {
  const line = slice('const handIntent = sourceIntent', 'continueOnReceiver(at); });');
  const run = async (change) => {
    const handed = [];
    const ctx = { receiverAdvanceId: 'lg-1', sourceIntent: 5, currentKey: 'pack#1', continueOnReceiver: (at) => handed.push(at) };
    let release; ctx.resumed = new Promise((r) => { release = r; });
    vm.createContext(withTvRequest(ctx));
    vm.runInContext(line, ctx);
    Object.assign(ctx, change); // while the history read was in flight
    release(42); await new Promise((r) => setImmediate(r));
    return handed;
  };
  assert.deepEqual(await run({}), [42]);
  assert.deepEqual(await run({ sourceIntent: 6 }), [], 'the next file makes its own resume decision and hand-off');
  assert.deepEqual(await run({ currentKey: 'pack#2' }), [], 'nor another episode of the same pack');
  assert.deepEqual(await run({ receiverAdvanceId: null }), [], 'a hand-off called off meanwhile stays off');
});
