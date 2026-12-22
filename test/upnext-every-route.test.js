'use strict';
// F3 part A (rc.19 audit #10 and #12). At the end of an episode on the Spritz TV app or over Google Cast, the
// Mac skipped the Up Next card and went straight to the next episode, and never counted it as an automatic
// advance, so "Still watching?" could not fire there and a season played all night. With nothing next, both
// went home instead of Replay. They now end the way DLNA does: the TV is let go, the Mac shows the card, and
// the next episode goes back to the same TV only if it is taken.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function context(calls, extra) {
  const ctx = Object.assign({ engine: 'mpv', castHost: null, castAdvanceHost: null, receiverAdvanceId: null, tvAdvance: null,
    currentKey: '/Show/Show.S01E02.mp4', console: { warn() {} },
    exitChromecast: () => calls.push('exit'), paintEndClock() {}, leaveReceiver: (resume) => calls.push('leave ' + resume),
    onEnded: (g) => calls.push(g ? 'up next' : 'replay'), stop: () => calls.push('stop'),
    playNext: () => { calls.push('next now'); return true; }, handBack() {}, hideSpinner() {}, toast() {},
    soda: { history: { remove: (k) => calls.push('forget ' + k) } } }, extra);
  vm.createContext(ctx);
  return ctx;
}

test('Google Cast: the end of an episode offers Up Next; taking it keeps the TV', () => {
  const calls = []; let handler;
  const ctx = context(calls, { engine: 'chromecast', castHost: '192.168.1.5' });
  ctx.soda.cast = { onEvent: (fn) => { handler = fn; } };
  vm.runInContext(slice('soda.cast.onEvent((ev) => {', 'soda.dlna.onEvent((ev) => {'), ctx);
  handler({ type: 'ended' });
  assert.deepEqual(calls, ['exit', 'up next'], 'the card, not the next episode straight away or home');
  assert.equal(ctx.castAdvanceHost, null, 'nothing goes to the TV while the card counts down');
  assert.equal(typeof ctx.tvAdvance, 'function');
  ctx.tvAdvance();
  assert.equal(ctx.castAdvanceHost, '192.168.1.5', 'taken: the next episode is cast to the same TV');
});

test('Spritz TV app: the end of an episode offers Up Next; taking it keeps the TV', () => {
  const calls = [];
  const ctx = context(calls);
  vm.runInContext(slice('function receiverFinished(target) {', 'async function continueOnReceiver(startAt)'), ctx);
  ctx.receiverFinished({ id: 'lg' });
  assert.deepEqual(calls, ['leave false', 'up next'], 'the card, not the next episode straight away or home');
  assert.equal(ctx.receiverAdvanceId, null, 'nothing goes to the TV while the card counts down');
  assert.equal(typeof ctx.tvAdvance, 'function');
  ctx.tvAdvance();
  assert.equal(ctx.receiverAdvanceId, 'lg', 'taken: the next episode goes to the same TV');
});

test('both routes reach the card through onEnded, which counts toward "Still watching?" and forgets the resume point', () => {
  // onEnded → offerUpNext → acceptUpNext(true) is what increments autoAdvances; a route that bypasses it never asks.
  const ended = slice('function onEnded(genuine) {', 'function showEnded()');
  assert.match(ended, /soda\.history\.remove\(currentKey, true\)/);
  assert.match(slice('function acceptUpNext(auto) {', 'function cancelUpNext()'), /if \(auto\) autoAdvances\+\+/);
});
