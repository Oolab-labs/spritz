'use strict';
// Keep waiting / Stop on the "Nothing has arrived for a minute" card (mockup next/tv-next.html `waitstuck`). Focus
// starts on Keep waiting, so a stray OK does no harm. Left/Right choose and OK answers; Back keeps its usual
// press-twice-to-stop, and the media keys still work.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tv, film, said, starve } = require('./helpers/tv-page');
const W = require('../webos-receiver/waiting'), M = require('../webos-receiver/messages');

test('the stuck card asks, instead of telling the viewer which key to press', () => {
  const v = W.view({ loading: true, playedOnce: true, download: { rate: 0, sources: 0, at: 100000 }, zeroSince: 30000, now: 100000 });
  assert.equal(v.kind, 'stuck');
  assert.equal(v.t2, 'No one is sharing this part right now');
  assert.equal(v.ask, true);
  assert.ok(v.t2.length <= 38, 'one row, like "Press Back again to stop" which takes its place: the box and its buttons stay where they are');
  assert.equal(W.view({ loading: true, playedOnce: true, download: { rate: 5e5, sources: 3, at: 100000 }, zeroSince: null, now: 100000 }).ask, false);
});

test('the remote: Left/Right choose, OK answers, anything else is not the question\'s', () => {
  const ASK = ['wait-keep', 'wait-stop'];
  assert.deepEqual(M.key('Right', ASK, 'wait-keep'), { focus: 'wait-stop' });
  assert.deepEqual(M.key('Left', ASK, 'wait-stop'), { focus: 'wait-keep' });
  assert.deepEqual(M.key('Left', ASK, 'wait-keep'), { focus: 'wait-keep' });
  assert.deepEqual(M.key('Enter', ASK, 'wait-keep'), { press: 'wait-keep' });
  assert.deepEqual(M.key('Enter', ASK, 'wait-stop'), { press: 'wait-stop' });
  assert.equal(M.key('', ASK, 'wait-keep'), null, 'Back, Up and Down keep what they do');
  assert.equal(M.key('Enter', ASK, 'tracks-choice'), null, 'the remote is on an icon');
  assert.equal(M.key('Right', ['ep-cancel'], 'ep-cancel'), null, 'one button: nothing to choose, so Right moves the film');
});

const stuck = () => { const t = tv(); film(t); starve(t, 64); return t; };
const asks = (t) => !!said(t) && !t.el('note-btns').hidden && !t.el('wait-keep').hidden && !t.el('wait-stop').hidden;
test('Keep waiting restarts the minute', () => {
  const t = stuck(); assert.equal(asks(t), true); assert.equal(t.focus(), 'wait-keep', 'a stray OK does no harm');
  t.press('OK'); assert.equal(asks(t), false); assert.equal(t.run('media.id'), 'm1');
  starve(t, 56); assert.equal(asks(t), false);
  starve(t, 8); assert.equal(asks(t), true);
});
test('Stop stops, and so does Back twice', () => {
  const t = stuck(); t.press('RIGHT'); t.press('OK'); assert.equal(t.run('media.id'), null);
  const u = stuck(); u.press('BACK'); assert.equal(u.run('media.id'), 'm1'); u.press('BACK'); assert.equal(u.run('media.id'), null);
});
test('the media keys come first', () => {
  const t = stuck(); t.press('PAUSE'); assert.equal(t.v.paused, true); assert.equal(asks(t), true);
  t.press('STOP'); assert.equal(t.run('media.id'), null);
});
