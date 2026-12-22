'use strict';
// Found in the rc.19 stability hunt (2026-12-09): pressing Next, Prev, a queue item, or dropping a file while one
// was playing ran showEnded(). open() asks main for `loadfile <url> replace`, and mpv ends the file it replaces
// with end-file reason STOP, which onEnded(false) treated like the user's Stop: fullscreen was exited and the
// button became Replay for the whole new file (file-loaded never repaints it, and mpv's pause did not change), so
// the next Space or media-key pause ran the Replay branch and restarted the new episode from 0.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function harness() {
  const icons = [], calls = { fsToggle: 0, load: [] };
  const cls = () => ({ classList: { add() {}, remove() {} }, textContent: '' });
  const ctx = {
    paintNext() {}, refreshNext() {}, engine: 'mpv', castWatchdog: null, advancing: false, currentKey: 'a', tvAdvance: null, torrentActive: false, receiverAdvanceId: null, sourceIntent: 1, filmOpening: false,
    mpvLive: false, replacingLive: false,
    st: { ended: false, fs: true, loaded: false, paused: true, subDelay: 0, audioDelay: 0 },
    showIcon: (i) => icons.push(i), hideSpinner() {}, showSpinner() {}, closeUpNext() {}, releaseTvUpNext() {}, armIdle() {}, refreshAir() {},
    maybeOfferResume: async () => {}, handBackAfterLoad() {}, updateNowPlaying() {}, fmtDelay: () => '', nextTarget: () => null,
    home: cls(), player: cls(), btnSubs: cls(), torrentStatus: cls(), controls: cls(), $: cls, document: { body: { style: {} } },
    soda: {
      history: { remove() {} }, fullscreen: { toggle() { calls.fsToggle++; } }, power: { block() {}, unblock() {} },
      player: { load(src) { calls.load.push(src); }, playbackActive() {} },
    },
  };
  ctx.handOffTo = () => undefined; // no TV waiting
  vm.createContext(ctx);
  vm.runInContext(slice('function dispatch(ev) {', '\n// ---- Up Next'), ctx);
  vm.runInContext(slice('function open(src, opts) {', '\nasync function openFileDialog'), ctx);
  const ev = (e) => vm.runInContext(`dispatch(${JSON.stringify(e)})`, ctx);
  return { ctx, icons, calls, ev };
}

test('Next / queue / drag-drop over a playing file does not run the ended state', () => {
  const h = harness();
  h.ev({ type: 'file-loaded' });                 // file A playing, fullscreen
  vm.runInContext('open("b.mkv")', h.ctx);       // switch to B
  h.ev({ type: 'end-file', reason: 2 });          // mpv: A stopped by loadfile replace
  h.ev({ type: 'file-loaded' });                 // B is up
  assert.equal(h.calls.fsToggle, 0, 'fullscreen must not be exited');
  assert.ok(!h.icons.includes('replay'), 'the new file must not show Replay: ' + h.icons.join(','));
  assert.equal(h.icons[h.icons.length - 1], 'pause');
  assert.equal(h.ctx.st.ended, false);
});

test('a Stop on the Mac still ends on Replay', () => {
  const h = harness();
  h.ev({ type: 'file-loaded' });
  h.ev({ type: 'end-file', reason: 2 });
  assert.deepEqual(h.icons, ['replay']);
  assert.equal(h.ctx.st.ended, true);
});

test('a file that fails to load over a playing one still reaches the ended state', () => {
  const h = harness();
  h.ev({ type: 'file-loaded' });
  vm.runInContext('open("bad.mkv")', h.ctx);
  h.ev({ type: 'end-file', reason: 2 });          // A replaced: swallowed
  h.ev({ type: 'end-file', reason: 4 });          // B failed: not swallowed
  assert.equal(h.icons[h.icons.length - 1], 'replay');
  assert.equal(h.ctx.st.ended, true);
});

test('opening after the last file already finished does not swallow the next file\'s failure', () => {
  const h = harness();
  h.ev({ type: 'file-loaded' });
  h.ev({ type: 'end-file', reason: 0 });          // A finished: mpv is idle, no STOP will follow
  vm.runInContext('open("bad.mkv")', h.ctx);
  h.ev({ type: 'end-file', reason: 4 });          // B failed
  assert.equal(h.icons[h.icons.length - 1], 'replay');
  assert.equal(h.ctx.st.ended, true);
});
