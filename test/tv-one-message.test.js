'use strict';
// One message at a time over a film (design 2026-12-22, tv-redesign/whole-app, "waiting"). Up to three cards used to
// stack in the corner: the Mac had gone, a spot could not be resumed, subtitles had failed. Now there is one box, in the
// place where the panels open. What answers a key comes first, then a question, then what passes by, then what lasts.
// The remote only ever answers what can be seen.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tv, film, said: box, starve } = require('./helpers/tv-page');
const M = (() => { try { return require('../webos-receiver/messages'); } catch (e) { return { pick: () => 'no module' }; } })();

const BUTTONS = ['wait-keep', 'wait-stop', 'ep-cancel'];
const asks = (t) => t.el('note').hidden || t.el('note-btns').hidden ? [] : BUTTONS.filter((id) => !t.el(id).hidden);
const playing = (name) => { const t = tv(); if (name) t.w.localStorage.setItem('spritz.macName', name); film(t); t.tick(300); return t; };
const QUESTION = ['Nothing has arrived for a minute', 'No one is sharing this part right now'];
const RESUME = "showToast(SpritzNotices.resumeFailed(3723, hhmmss))", RESUMED = ['Couldn’t resume at 1:02:03', 'Started from the beginning instead'];

test('three things to say at once: one box, one after the other', () => {
  const t = playing('Living Room Mac');
  t.run("subtitleNotice('unavailable')"); assert.deepEqual(box(t), ['Subtitles unavailable', 'Select the track again to retry']);
  t.run('setConn(false)'); assert.deepEqual(box(t), ['Living Room Mac disconnected', 'Playback continues']);
  t.run(RESUME); assert.deepEqual(box(t), RESUMED);
  t.tick(8100); assert.deepEqual(box(t), ['Living Room Mac disconnected', 'Playback continues']);
  t.run('setConn(true)'); assert.deepEqual(box(t), ['Subtitles unavailable', 'Select the track again to retry']);
});

test('nothing that passes by covers a question', () => {
  const t = playing(); starve(t, 64);
  assert.deepEqual([box(t), asks(t), t.focus()], [QUESTION, ['wait-keep', 'wait-stop'], 'wait-keep']);
  t.run(RESUME); t.run("subtitleNotice('unavailable')");
  assert.deepEqual([box(t), asks(t), t.focus()], [QUESTION, ['wait-keep', 'wait-stop'], 'wait-keep']);
});

test('a panel opens in the same place: no message over it, and what passes by waits its turn', () => {
  const t = playing(); t.run("openTrackMenu('subtitle')"); t.run(RESUME);
  assert.equal(box(t), null, 'a message lies over the open panel');
  t.tick(20000); assert.equal(box(t), null);
  t.press('BACK'); assert.deepEqual(box(t), RESUMED, 'it went by unseen behind the panel');
  t.tick(7500); assert.deepEqual(box(t), RESUMED); t.tick(700); assert.equal(box(t), null);
});

test('OK presses what has the white fill, not a question elsewhere on the screen', () => {
  const t = playing(); starve(t, 64);
  t.press('UP'); assert.equal(t.focus(), 'tracks-choice');
  t.press('OK'); assert.equal(t.run('!!trackMenu'), true, 'OK on Subtitles answered the question instead');
  assert.equal(box(t), null);
  t.press('BACK'); assert.deepEqual([box(t), t.focus()], [QUESTION, 'tracks-choice']);
  t.press('DOWN'); assert.equal(t.focus(), 'wait-keep', 'Down from the icons goes back to the question');
  t.press('RIGHT'); assert.equal(t.focus(), 'wait-stop');
  t.press('OK'); assert.equal(t.run('media.id'), null, 'Stop stops');
});

test('when the controls hide by themselves, the question has the remote again', () => {
  const t = playing(); starve(t, 64); t.press('UP'); assert.equal(t.focus(), 'tracks-choice');
  for (let i = 0; i < 4; i++) { t.msg({ type: 'download', mediaId: 'm1', rate: 0, sources: 0 }); t.tick(1500); }
  assert.deepEqual([t.run('uiShown'), t.focus()], [false, 'wait-keep']);
});

test('CH+ while it asks: the next episode has the box for its time, then the question is back', () => {
  const t = playing(); starve(t, 64);
  t.press('CHUP'); t.msg({ type: 'episode', dir: 'next', title: 'E2' });
  assert.deepEqual([box(t), asks(t)], [['Next: E2', 'Press CH+ again to play'], []]);
  t.msg({ type: 'download', mediaId: 'm1', rate: 0, sources: 0 }); t.tick(4200);
  assert.deepEqual([box(t), asks(t), t.focus()], [QUESTION, ['wait-keep', 'wait-stop'], 'wait-keep']);
});

test('Back while it asks: the same card says what a second press does, and its buttons stay', () => {
  const t = playing(); starve(t, 64);
  t.press('BACK'); assert.deepEqual([box(t), asks(t), t.focus()], [[QUESTION[0], 'Press Back again to stop'], ['wait-keep', 'wait-stop'], 'wait-keep']);
  t.tick(3100); assert.deepEqual(box(t), QUESTION);
  t.press('BACK'); t.press('BACK'); assert.equal(t.run('media.id'), null);
});

test('Back over an episode card that only tells: Back answers first', () => {
  const t = playing(); t.press('CHUP'); t.msg({ type: 'episode', dir: 'next', title: 'E2' });
  t.press('BACK'); assert.deepEqual(box(t), ['Next: E2', 'Press CH+ again to play'], 'the first one hides the controls');
  t.press('BACK'); assert.deepEqual(box(t), ['Press Back again to stop', '']);
});

test('Stop on the question leaves nothing behind that takes the remote on the home screen', () => {
  const t = playing(); starve(t, 64); t.run(RESUME); t.press('RIGHT'); t.press('OK');
  assert.deepEqual([t.run('media.id'), box(t), BUTTONS.includes(t.focus())], [null, null, false]);
  t.tick(9000); assert.equal(box(t), null);
});

test('one sign of waiting: the ring rests while the box explains the wait, and turns while a panel hides the box', () => {
  const t = playing(); starve(t, 6);
  assert.deepEqual([box(t)[0], t.el('loading').hidden], ['Waiting for more of the film', true]);
  t.run("openTrackMenu('subtitle')"); t.tick(300); assert.deepEqual([box(t), t.el('loading').hidden], [null, false]);
  t.press('BACK'); t.tick(300); assert.equal(t.el('loading').hidden, true);
});

test('the Mac is called by its name, and a frozen film does not continue', () => {
  const t = playing('Living Room Mac'); t.run('setConn(false)');
  assert.deepEqual(box(t), ['Living Room Mac disconnected', 'Playback continues']);
  t.v.readyState = 2; t.tick(3000);
  assert.deepEqual([box(t), t.el('loading').hidden], [['Waiting for Living Room Mac', 'It may be asleep, or Spritz may be closed'], true]);
  const n = playing(); n.run('setConn(false)'); assert.equal(box(n)[0], 'Your Mac disconnected');
  n.v.readyState = 2; n.tick(3000); assert.equal(box(n)[0], 'Waiting for your Mac');
});

test('Cancel on a slow episode: only while it can be seen', () => {
  const t = tv(); t.run('macAnswers = true'); film(t); t.press('CHUP'); t.msg({ type: 'episode', dir: 'next', title: 'E2' }); t.press('CHUP');
  assert.deepEqual([box(t), asks(t)], [['E2', 'Opening on your Mac…'], []]);
  t.tick(15200); assert.deepEqual([box(t)[0], asks(t), t.focus()], ['E2', ['ep-cancel'], 'ep-cancel']);
  t.run("openTrackMenu('subtitle')"); assert.equal(box(t), null);
  t.sent.length = 0; t.press('OK'); assert.equal(t.sent.some((m) => m[0] === 'cancel'), false, 'OK in the panel cancelled the episode');
});

test('failed subtitles say so, then leave the film alone', () => {
  const t = playing(); t.run("subtitleNotice('unavailable')"); assert.ok(box(t));
  t.tick(8200); assert.equal(box(t), null);
  t.run("subtitleNotice('fetching', 'English')"); t.tick(30000);
  assert.deepEqual(box(t), ['Loading subtitles…', 'English'], 'still loading: still said');
});

const say = (t, more) => ({ mark: '', t, h: '', ...more });
test('the order, in one place', () => {
  const all = { episode: say('episode'), stuck: say('stuck', { ask: ['wait-keep'] }), back: null, toast: say('toast'), data: say('data'), away: say('away'), subs: say('subs'), format: say('format') };
  const seen = [];
  for (let i = 0; i < 9; i++) { const v = M.pick(all); if (!v) break; seen.push(v.kind); all[v.kind] = null; }
  assert.deepEqual(seen, ['episode', 'stuck', 'toast', 'data', 'away', 'subs', 'format']);
  assert.equal(M.pick({}), null);
});

test('Back answers over everything; over a question it takes only the line', () => {
  const back = say('Press Back again to stop');
  assert.equal(M.pick({ back, episode: say('E2') }).t, back.t);
  assert.equal(M.pick({ back, toast: say('x') }).t, back.t);
  const q = M.pick({ back, stuck: say('Nothing', { h: 'why', ask: ['wait-keep', 'wait-stop'], still: true }) });
  assert.deepEqual([q.kind, q.t, q.h, q.ask, q.still], ['stuck', 'Nothing', back.t, ['wait-keep', 'wait-stop'], true]);
});
