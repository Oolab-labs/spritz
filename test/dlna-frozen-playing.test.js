'use strict';

// Found on the LG (cast audit 2026-12-14): press Home on the remote during a DLNA cast and the TV's
// renderer keeps answering GetTransportInfo with PLAYING while GetPositionInfo stays frozen — for as
// long as it was watched (150 s in the audit cell, 70+ s in a direct probe). The poll hands back only on
// STOPPED, so the Mac sat on "casting" with a frozen clock until the user pressed Stop.

const { test } = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const watch = (...a) => require('../src/main/dlna-frozen.js').dlnaFrozenWatch(...a);

test('PLAYING with a position that has not moved for 25 s is frozen', () => {
  let now = 0;
  const w = watch({ now: () => now });
  assert.strictEqual(w('PLAYING', 60), false);
  now = 10000; assert.strictEqual(w('PLAYING', 61), false, 'moving');
  now = 20000; assert.strictEqual(w('PLAYING', 61), false, 'still within the limit');
  now = 36500; assert.strictEqual(w('PLAYING', 61), true, '25 s since it last moved');
});

test('a paused or loading TV is not frozen, however long it sits', () => {
  let now = 0;
  const w = watch({ now: () => now });
  w('PLAYING', 60);
  for (const s of ['PAUSED_PLAYBACK', 'TRANSITIONING']) { now += 60000; assert.strictEqual(w(s, 60), false, s); }
  now += 10000; assert.strictEqual(w('PLAYING', 60), false, 'the clock restarts when it plays again');
});

test('a TV Spritz itself paused is not frozen', () => {
  let now = 0, paused = true;
  const w = watch({ now: () => now, pausedByUs: () => paused });
  w('PLAYING', 60); now = 60000;
  assert.strictEqual(w('PLAYING', 60), false, 'some TVs keep saying PLAYING after a Pause');
  paused = false; now = 70000; assert.strictEqual(w('PLAYING', 60), false, 'the limit starts again from the resume');
  now = 96000; assert.strictEqual(w('PLAYING', 60), true);
});

// The poll itself, sliced from main.js like test/dlna-poll-backoff.test.js.
const source = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };
function harness(url) {
  const pos = [], ts = [], sent = [], loads = [];
  let tick = null, now = 0;
  const ctx = {
    castEngine: 'dlna', castAttempt: 0, lastAvTime: 0, mpvLastUrl: url, torrent: { setPlayhead() {} },
    playheadUpdate: () => null, finishedOnTv: () => false, loadOpts: () => ({}), dlnaStartGate: () => () => true,
    dlnaFrozenWatch: (o) => require('../src/main/dlna-frozen.js').dlnaFrozenWatch(Object.assign({}, o, { now: () => now })),
    dlnaLocalPath: (u) => (/^\//.test(u) ? u : null), dlnaPausedByUs: false,
    setInterval: (fn) => { tick = fn; return 1; }, clearInterval: () => { tick = null; },
    send: (ch, m) => sent.push(m), setEngine: (e) => { ctx.castEngine = e; },
    mpvAddon: { command: (...a) => loads.push(a) },
    dlna: { position: (cb) => pos.push(cb), transportState: (cb) => ts.push(cb), stop: () => {} }
  };
  vm.createContext(ctx);
  vm.runInContext('let dlnaPoll = null;\n' + slice('  function stopDlnaPoll()', '  // ---- Spritz Receiver') + '\nthis.startDlnaPoll = startDlnaPoll; this.polling = () => !!dlnaPoll;', ctx);
  ctx.startDlnaPoll(0);
  const round = (state, cur) => { tick(); const n = ts.length - 1; pos[n]({ cur, dur: 600 }); ts[n](state); now += 1000; };
  return { ctx, sent, loads, round };
}

test('a local DLNA cast frozen on PLAYING hands back to the Mac at the frozen place, and says so', () => {
  const h = harness('/film.mkv');
  for (let i = 0; i < 10; i++) h.round('PLAYING', 50 + i);   // playing: 50..59
  for (let i = 0; i < 30 && h.ctx.polling(); i++) h.round('PLAYING', 59); // Home pressed: frozen at 59
  assert.strictEqual(h.ctx.polling(), false, 'still polling a TV that stopped playing 30 s ago');
  assert.strictEqual(h.ctx.castEngine, 'mpv');
  assert.ok(h.loads.some((a) => a[0] === 'loadfile' && a[1] === '/film.mkv'), 'local playback not resumed');
  assert.strictEqual(h.ctx.lastAvTime, 59, 'resumes where the TV stopped');
  assert.ok(h.sent.some((m) => m.type === 'error' && /stopped playing/i.test(m.message)), 'no note shown');
});

test('a torrent cast frozen on PLAYING is left alone: a stalled download freezes it too', () => {
  const h = harness('http://127.0.0.1:5/webtorrent/abc/film.mkv');
  for (let i = 0; i < 10; i++) h.round('PLAYING', 50 + i);
  for (let i = 0; i < 60; i++) h.round('PLAYING', 59);
  assert.strictEqual(h.ctx.polling(), true);
  assert.strictEqual(h.ctx.castEngine, 'dlna');
});
