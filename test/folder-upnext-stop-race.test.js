'use strict';
// Found in the rc.19 stability hunt (2026-12-09), after PR #147 stopped re-saving finished files: on the folder
// Up Next path onEnded set `advancing` at once but st.ended only once soda.fsSiblings() answered (offerUpNext or
// showEnded set it). A Stop or a quit in that window ran flushProgress(), which only checks st.ended, and wrote the
// just-finished file back to history at its last time-pos (about its full duration), so it came back in Continue
// Watching after it had been removed.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function harness() {
  const calls = { saved: [], removed: [], offered: [], ended: 0 };
  let answer = null;
  const ctx = {
    paintNext() {}, refreshNext() {}, engine: 'mpv', castWatchdog: null, advancing: false, currentKey: 'ep1', currentLocalPath: '/tv/ep1.mkv',
    sourceIntent: 1, folderIntent: 0, resumeReady: true, lastRemotePos: 0, lastRemoteDur: 0,
    st: { ended: false, loaded: true, paused: false, currentTime: 2580 },
    nextTarget: () => 'folder', titleFromSrc: (s) => s, routeSource() {},
    offerUpNext: (t) => { calls.offered.push(t.title); ctx.st.ended = true; },
    showEnded: () => { calls.ended++; ctx.st.ended = true; },
    saveProgress: (t) => calls.saved.push(t),
    soda: {
      history: { remove: (k) => calls.removed.push(k), save() {} },
      fsSiblings: () => new Promise((resolve) => { answer = resolve; }), // the reply is still on its way
    },
  };
  vm.createContext(ctx);
  vm.runInContext(slice('function onEnded(genuine) {', '\n// The finished state'), ctx);
  vm.runInContext(slice('function flushProgress() {', '\nlet resumeOwner'), ctx);
  vm.runInContext(slice('function askFolderNext(found, none) {', '\n// The Next button'), ctx);
  return { ctx, calls, answer: (v) => answer(v) };
}

test('a Stop or quit while the folder lookup is pending does not re-save the finished file', () => {
  const h = harness();
  vm.runInContext('onEnded(true)', h.ctx);          // genuine EOF on the last queued file of a folder
  assert.deepEqual(h.calls.removed, ['ep1'], 'the finished file is removed from history');
  vm.runInContext('flushProgress()', h.ctx);        // stop() and beforeunload both flush first
  assert.deepEqual(h.calls.saved, [], 'the finished file must not be written back: ' + h.calls.saved.join(','));
});

test('the folder lookup still offers the next episode once it answers', async () => {
  const h = harness();
  vm.runInContext('onEnded(true)', h.ctx);
  h.answer({ next: '/tv/ep2.mkv' });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(h.calls.offered, ['/tv/ep2.mkv']);
  assert.equal(h.calls.ended, 0);
});

test('no next episode still ends on Replay', async () => {
  const h = harness();
  vm.runInContext('onEnded(true)', h.ctx);
  h.answer({});
  await new Promise((r) => setImmediate(r));
  assert.equal(h.calls.ended, 1);
  assert.deepEqual(h.calls.offered, []);
});

test('a file still playing is flushed as before', () => {
  const h = harness();
  vm.runInContext('flushProgress()', h.ctx);
  assert.deepEqual(h.calls.saved, [2580]);
});
