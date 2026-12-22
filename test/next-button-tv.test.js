'use strict';
// The Next episode button on the TV (mockup next-episode-button, approved 2026-12-22): it comes up when the credits
// start, by the TV's own clock. The whole TV page runs; the test is the Mac, the remote and the clock.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tv, film, said } = require('./helpers/tv-page');

const CREDITS = 2800; // of 3000 s

// A film playing just before its credits, its controls gone, and the Mac's word about the next one (null: none came).
function watching(word) {
  const t = tv(); t.run('macAnswers=true'); film(t);
  t.v.currentTime = CREDITS - 10; t.tick(6000);
  if (word !== null) t.msg(Object.assign({ type: 'nextbutton', mediaId: 'm1', sec: CREDITS, title: 'Show · S01E02' }, word));
  t.sent.length = 0;
  return t;
}
const at = (t, sec, ms = 1000) => { t.v.currentTime = sec; t.tick(ms); };
// In its credits, the button fully there.
function up(word) { const t = watching(word); at(t, CREDITS + 1); t.tick(1500); assert.ok(shown(t), 'the button is up'); return t; }
const has = (t, id, c) => String(t.el(id).className).split(' ').includes(c);
const shown = (t) => has(t, 'nextep', 'on');
const starting = (t) => has(t, 'nextep', 'starting');
const card = (t) => !!said(t); // a message in its place
const asks = (t) => t.sent.filter(([type]) => type === 'upnext').map(([, f]) => f);
// Another film from the Mac, up to where it plays.
const load = (t, id, title, startSec = 0) => {
  t.msg({ type: 'load', mediaId: id, url: 'http://x/b.m3u8', title, startSec });
  for (const e of ['loadedmetadata', 'playing']) (t.v.L[e] || []).slice().forEach((f) => f({}));
};
const pointer = (t) => t.w.document.listeners.mousemove.forEach((f) => f({}));

test('it comes up when the credits start, with nothing more from the Mac', () => {
  const t = watching();
  at(t, CREDITS - 1); assert.equal(shown(t), false, 'not before');
  at(t, CREDITS); assert.equal(shown(t), true);
  assert.equal(t.el('nextep-w').textContent, 'Next episode');
});

test('in a queue it says Play next', () => {
  const t = up({ queue: true });
  assert.equal(t.el('nextep-w').textContent, 'Play next');
});

test('no word from the Mac, or word about another film: no button', () => {
  for (const word of [null, { mediaId: 'm9' }]) { const t = watching(word); at(t, 2990); assert.equal(shown(t), false); }
});

test('the word can arrive before the film it is about', () => {
  const t = tv(); t.run('macAnswers=true');
  t.msg({ type: 'nextbutton', mediaId: 'm1', sec: CREDITS });
  film(t); t.tick(6000); at(t, CREDITS + 1);
  assert.equal(shown(t), true);
});

test('OK pauses while the button is still fading in, and plays the next episode once it is there', () => {
  const t = watching();
  at(t, CREDITS + 1); assert.ok(shown(t));
  t.tick(500); t.press('OK');
  assert.deepEqual([t.v.paused, asks(t).length], [true, 0], 'too early: it was meant for the film');
  const u = up(); u.press('OK');
  const [ask] = asks(u);
  assert.deepEqual([ask.choice, ask.mediaId, Number.isInteger(ask.req), u.v.paused], ['play', 'm1', true, false]);
});

test('after OK it says Starting, the film plays on, and a second OK does nothing', () => {
  const t = up(); t.press('OK');
  assert.ok(shown(t) && starting(t)); assert.equal(card(t), false, 'the button says it, so the card does not');
  t.press('OK'); t.tick(3000);
  assert.deepEqual([asks(t).length, t.v.paused, starting(t)], [1, false, true]);
});

test('a slow start: after 15 s the card with Cancel takes over from the button', () => {
  const t = up(); t.press('OK'); t.tick(14000);
  assert.ok(starting(t)); assert.equal(card(t), false);
  t.tick(2500);
  assert.equal(shown(t), false, 'one thing at a time');
  assert.deepEqual([said(t)[0], t.el('note-btns').hidden, t.el('ep-cancel').hidden], ['Show · S01E02', false, false]);
});

test('the next episode arriving ends it', () => {
  const t = up(); t.press('OK'); t.tick(4000);
  load(t, 'm2', 'Show.S01E02.mkv');
  assert.equal(shown(t), false, 'at once');
  t.v.currentTime = 1; t.tick(8000);
  assert.deepEqual([shown(t), starting(t), card(t)], [false, false, false]);
});

test('Back puts it away for the rest of the episode, and does not leave the film', () => {
  const t = up(); t.press('BACK');
  assert.equal(shown(t), false); assert.equal(said(t), null, 'no "Press Back again to stop"'); assert.equal(t.run('media.id'), 'm1');
  t.msg({ type: 'nextbutton', mediaId: 'm1', sec: CREDITS - 5 }); at(t, 2900, 3000);
  assert.equal(shown(t), false, 'not back when the Mac finds a better time');
  load(t, 'm1b', 'Show.S01E01.mkv', 2900);
  t.msg({ type: 'nextbutton', mediaId: 'm1b', sec: CREDITS }); at(t, 2910, 7000);
  assert.equal(shown(t), false, 'nor after a change of audio, which sends the same episode again');
  load(t, 'm2', 'Show.S01E02.mkv');
  t.msg({ type: 'nextbutton', mediaId: 'm2', sec: CREDITS }); at(t, 2910, 7000);
  assert.equal(shown(t), true, 'the next episode has its own');
});

test('stopping and watching the same episode again brings it back', () => {
  const t = up(); t.press('BACK'); t.run('stop()'); film(t);
  t.msg({ type: 'nextbutton', mediaId: 'm1', sec: CREDITS }); at(t, 2900, 7000);
  assert.equal(shown(t), true);
});

test('it steps aside for the controls, where OK pauses, and comes back when they close', () => {
  const t = up(); t.press('DOWN');
  assert.equal(shown(t), false);
  t.press('OK'); assert.deepEqual([t.v.paused, asks(t).length], [true, 0]);
  t.press('OK'); assert.equal(t.v.paused, false);
  at(t, 2850, 6000); assert.equal(shown(t), true);
});

test('coming back counts as new: OK pauses again until it is fully there', () => {
  const t = up(); t.press('DOWN'); t.tick(5000); assert.equal(shown(t), true, 'the controls have closed');
  t.press('OK');
  assert.deepEqual([t.v.paused, asks(t).length], [true, 0]);
});

test('with the pointer out it stays, and a click plays the next episode', () => {
  const t = up(); pointer(t);
  assert.ok(shown(t), 'the pointer\'s row leaves room for it');
  t.el('nextep').click();
  assert.equal(asks(t).length, 1); assert.ok(starting(t));
});

test('with the pointer out, OK away from the button still pauses', () => {
  const t = up(); pointer(t); t.press('OK');
  assert.deepEqual([t.v.paused, asks(t).length], [true, 0]);
});

test('with the pointer out, Back closes its controls first', () => {
  const t = up(); pointer(t); t.press('BACK');
  assert.deepEqual([t.run('uiShown'), shown(t)], [false, true]);
  t.press('BACK'); assert.equal(shown(t), false);
});

test('going back into the episode takes it away', () => {
  const t = up(); at(t, CREDITS - 200);
  assert.equal(shown(t), false);
  const u = up(); u.v.currentTime = CREDITS - 200; u.press('OK');
  assert.deepEqual([u.v.paused, asks(u).length], [true, 0], 'OK goes by where the film is, not by the last tick');
});

test('the Up next card takes over at once, also from a press the Mac had not taken yet', () => {
  for (const pressed of [false, true]) {
    const t = up(); if (pressed) t.press('OK');
    t.msg({ type: 'upnext', title: 'Show S01E02', detail: '', left: 8, seconds: 8, still: false });
    assert.deepEqual([shown(t), card(t), t.focus()], [false, false, 'upnext-go']);
  }
});

test('"nothing follows" about another film changes nothing', () => {
  const t = up(); t.msg({ type: 'nextbutton', mediaId: 'm0', none: true });
  assert.equal(shown(t), true);
});

test('never with something else that is on the screen, or while the film stands still', () => {
  const cases = {
    'Up next card': (t) => t.msg({ type: 'upnext', title: 'Show S01E02', detail: '', left: 8, seconds: 8, still: false }),
    'Episodes list': (t) => { t.run('openEpisodes()'); },
    'paused': (t) => { t.v.paused = true; t.run('hideUi()'); },
    'the film over': (t) => { t.v.ended = true; t.v.paused = true; t.run('hideUi()'); },
    'the film over, as this LG says it': (t) => { t.run('media.ranOut = true'); },
    'can\'t play': (t) => { t.v.error = { code: 4 }; t.v.L.error.forEach((f) => f({})); },
    'Subtitle timing': (t) => { t.run('openTiming()'); },
    'a list opened with the pointer': (t) => { pointer(t); t.run('openEpisodes(); pointerMode = true'); },
    'removed from the Mac': (t) => { t.run("showRemovedOver('removed')"); },
    'Keep waiting?': (t) => { t.run("note('stuck', { t: 'Nothing has arrived for a minute', ask: ['wait-keep', 'wait-stop'] })"); },
    'an episode asked for with CH+': (t) => { t.press('CHUP'); t.msg({ type: 'episode', dir: 'next', title: 'Show · S01E02' }); t.press('CHUP'); t.run('hideUi()'); },
    'the Mac out of reach': (t) => { t.run('macLinked=false'); }
  };
  for (const [name, happen] of Object.entries(cases)) {
    const t = up(); happen(t); t.run('paintUiClass()');
    assert.equal(shown(t), false, name);
  }
});

// A Wi-Fi drop. The film plays on from what the TV holds; on its return the Mac says the same again.
test('the Mac out of reach for a moment: it goes, and comes back; put away with Back, it stays away', () => {
  const drop = (t) => {
    t.run('macLinked=false; paintUiClass()'); assert.equal(shown(t), false, 'nobody to ask');
    t.run('macLinked=true'); t.msg({ type: 'nextbutton', mediaId: 'm1', sec: CREDITS, title: 'Show · S01E02' }); t.sent.length = 0;
  };
  const t = up(); drop(t); assert.equal(shown(t), true);
  t.press('OK'); assert.equal(asks(t).length, 0, 'it has only just come back: OK pauses');
  const u = up(); drop(u); u.tick(1500); u.press('OK'); assert.equal(asks(u).length, 1);
  const v = up(); v.press('BACK'); drop(v); v.tick(1500); assert.equal(shown(v), false);
});

test('subtitles sit higher only while it is up on its own', () => {
  const t = watching(); at(t, CREDITS - 2); assert.equal(has(t, 'stage', 'nextep'), false);
  at(t, CREDITS + 1); assert.equal(has(t, 'stage', 'nextep'), true);
  t.press('DOWN'); assert.deepEqual([has(t, 'stage', 'nextep'), has(t, 'stage', 'controls')], [false, true]);
});

test('nothing follows any more: it goes', () => {
  const t = up(); t.msg({ type: 'nextbutton', mediaId: 'm1', none: true }); t.tick(1000);
  assert.equal(shown(t), false);
});

test('refused: the card says why, the film plays on, and it can be tried again', () => {
  const t = up(); t.press('OK');
  t.msg({ type: 'answer', request: 'upnext', state: 'refused', reason: 'changed', req: asks(t)[0].req });
  assert.deepEqual([starting(t), card(t), t.v.paused], [false, true, false]);
  t.tick(9500); t.press('OK');
  assert.equal(asks(t).length, 2);
});

test('Back while it says Starting is today\'s Back: the Mac has left this episode already', () => {
  const t = up(); t.press('OK'); t.press('BACK');
  assert.deepEqual([said(t)[0], t.run('media.id'), starting(t)], ['Press Back again to stop', 'm1', true]);
});

test('whatever hides Starting, the card says it instead, and only one of them at a time', () => {
  const t = up(); t.press('OK'); t.press('DOWN');
  assert.deepEqual([shown(t), card(t)], [false, true], 'the controls are open');
  t.tick(6000); assert.deepEqual([starting(t), card(t)], [true, false], 'and closed again');
  t.v.ended = true; t.v.paused = true; (t.v.L.ended || []).forEach((f) => f({}));
  assert.deepEqual([shown(t), card(t)], [false, true], 'the credits are over');
});
