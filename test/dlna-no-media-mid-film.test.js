'use strict';

// Sweep 2026-12-14 (SWEEP-partial-output-2026-12-14.md, item 4): once a DLNA cast had been PLAYING, a TV
// that dropped the item and reported NO_MEDIA_PRESENT mid-film (rather than STOPPED) matched no branch of
// the poll: not the end (finishedOnTv needs the last 10 s), not the STOPPED hand-back. Every answer reset
// the miss count, so "Lost contact" never fired either. The Mac sat on "casting" for good.

const { test } = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };
function harness() {
  const pos = [], ts = [], sent = [], loads = [];
  let tick = null;
  const ctx = {
    castEngine: 'dlna', castAttempt: 0, lastAvTime: 0, mpvLastUrl: '/film.mkv', torrent: { setPlayhead() {} },
    playheadUpdate: () => null, finishedOnTv: require('../src/main/dlna-end.js').finishedOnTv, loadOpts: () => ({}),
    dlnaStartGate: () => () => true, dlnaFrozenWatch: () => () => false, dlnaLocalPath: () => '/film.mkv', dlnaPausedByUs: false,
    setInterval: (fn) => { tick = fn; return 1; }, clearInterval: () => { tick = null; },
    send: (ch, m) => sent.push(m), setEngine: (e) => { ctx.castEngine = e; },
    mpvAddon: { command: (...a) => loads.push(a) },
    dlna: { position: (cb) => pos.push(cb), transportState: (cb) => ts.push(cb), stop: () => {} }
  };
  vm.createContext(ctx);
  vm.runInContext('let dlnaPoll = null;\n' + slice('  function stopDlnaPoll()', '  // ---- Spritz Receiver') + '\nthis.startDlnaPoll = startDlnaPoll; this.polling = () => !!dlnaPoll;', ctx);
  ctx.startDlnaPoll(0);
  const round = (state, cur) => { tick(); const n = ts.length - 1; pos[n]({ cur, dur: 600 }); ts[n](state); };
  return { ctx, sent, loads, round };
}

test('NO_MEDIA_PRESENT mid-film after playing hands back to the Mac, like STOPPED', () => {
  const h = harness();
  for (let i = 0; i < 5; i++) h.round('PLAYING', 100 + i);
  h.round('NO_MEDIA_PRESENT', 0); // the TV dropped the item; its position reads 0 again
  assert.strictEqual(h.ctx.castEngine, 'mpv', 'still casting to a TV that has no media');
  assert.strictEqual(h.ctx.polling(), false);
  assert.ok(h.loads.some((a) => a[0] === 'loadfile' && a[1] === '/film.mkv'), 'local playback not resumed');
  assert.ok(h.ctx.lastAvTime >= 100, 'resumes where the TV was, not at the 0 it reports with no media (got ' + h.ctx.lastAvTime + ')');
  assert.ok(h.sent.some((m) => m.type === 'stopped'), 'the renderer is told the cast stopped');
});

test('NO_MEDIA_PRESENT before the TV ever played is still the start-up blip, not a stop', () => {
  const h = harness();
  h.round('NO_MEDIA_PRESENT', 0);
  h.round('TRANSITIONING', 0);
  assert.strictEqual(h.ctx.castEngine, 'dlna');
  assert.strictEqual(h.ctx.polling(), true);
});

test('NO_MEDIA_PRESENT at the end is still the film ending', () => {
  const h = harness();
  for (let i = 0; i < 3; i++) h.round('PLAYING', 595 + i);
  h.round('NO_MEDIA_PRESENT', 597);
  assert.ok(h.sent.some((m) => m.type === 'ended'), 'the end must stay an end');
});
