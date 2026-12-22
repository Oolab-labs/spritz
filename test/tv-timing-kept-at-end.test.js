'use strict';
// The subtitle timing was still being changed when the film ended. The panel stayed on screen, beside Up next and out of
// the remote's reach, and the change went with the film: the next episode started with the old timing. Now the end of
// the film keeps it, as OK does. The Mac has to hear it before it hears of the end: once it has sent the TV home or
// opened the next film, it takes no more timing for this one.
// The whole TV page; the test is the Mac, the player and the remote.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tv, film } = require('./helpers/tv-page');

const CARD = { type: 'upnext', title: 'Show · S01E02', detail: 'Next in this folder', seconds: 8, left: 8, still: false };
const ENDS = {
  'the player says it ended': (t) => { Object.assign(t.v, { currentTime: 3000, ended: true, paused: true }); t.v.L.ended.forEach((f) => f({})); },
  'the clock runs out to Infinity, as for a stream that was still growing': (t) => { Object.assign(t.v, { currentTime: Infinity, duration: Infinity }); t.tick(1100); }
};
// A film that came with `was` seconds of delay, its timing panel open, then these keys.
function adjusting(keys, was = 0) {
  const t = tv(); film(t); t.run('media.subDelay = ' + was + '; openTiming()'); keys.forEach((k) => t.press(k));
  t.sent.length = 0; assert.equal(t.el('nudge').hidden, false);
  return t;
}
const next = (t, subDelay = 0) => t.msg({ type: 'load', mediaId: 'm2', url: 'http://x/b.m3u8', title: 'Show.S01E02.mkv', startSec: 0, subDelay });
const said = (t) => t.sent.filter(([type]) => ['subdelay', 'state', 'upnext'].includes(type)).map(([type, f]) => type === 'subdelay' ? f.mediaId + ' ' + f.sec + ' s' : f.state || f.choice);
const open = (t) => t.run('timingOpen') || !t.el('nudge').hidden;

for (const [how, end] of Object.entries(ENDS)) {
  test('the film ends with the panel open: the change is kept, and the Mac hears it first (' + how + ')', () => {
    const t = adjusting(['RIGHT', 'RIGHT', 'RIGHT']); end(t);
    assert.deepEqual(said(t), ['m1 0.3 s', 'ended']); assert.equal(open(t), false);
    t.msg({ type: 'stop' }); assert.deepEqual(said(t), ['m1 0.3 s', 'ended', 'idle'], 'nothing follows: the TV goes home');
  });
}

test('Up next comes up without the panel, and nothing is sent twice', () => {
  for (const [key, answer] of [['OK', 'play'], ['BACK', 'cancel']]) {
    const t = adjusting(['LEFT']); ENDS['the player says it ended'](t); t.msg(CARD);
    assert.equal(t.el('upnext').hidden, false); assert.equal(open(t), false);
    t.press(key); assert.deepEqual(said(t), ['m1 -0.1 s', 'ended', answer]);
    next(t, -0.1);
    assert.deepEqual(said(t).slice(3), ['loading']); assert.equal(t.run('media.subDelay'), -0.1);
  }
});

test('nothing changed, or put back where it was: the panel goes and nothing is sent', () => {
  for (const keys of [[], ['RIGHT', 'LEFT']]) {
    const t = adjusting(keys, 0.5); ENDS['the player says it ended'](t);
    assert.deepEqual(said(t), ['ended']); assert.equal(open(t), false);
  }
});

test('a panel answered before the end stands as it was answered: nothing more is sent', () => {
  for (const [key, left] of [['OK', 0.1], ['BACK', 0]]) {
    const t = adjusting(['RIGHT']); t.press(key); t.sent.length = 0; ENDS['the player says it ended'](t);
    assert.deepEqual(said(t), ['ended'], key); assert.equal(t.run('media.subDelay'), left, key);
  }
});

test('a film stopped or replaced before its end still takes an open change with it', () => {
  for (const [how, go] of [['stopped', (t) => t.press('STOP')], ['replaced', (t) => next(t)], ['paused', (t) => { t.v.pause(); t.v.L.pause.forEach((f) => f({})); }]]) {
    const t = adjusting(['RIGHT']); go(t);
    assert.equal(t.sent.some(([type]) => type === 'subdelay'), false, how); assert.equal(open(t), how === 'paused', how);
  }
});
