'use strict';
// Review 2026-12-15 (bugs 5 and 6), run over the whole TV page.
// - Hovering a button with the Magic Remote moves real focus; OK must do what the FOCUSED button says, on the removed
//   card and on the question (it acted on a remembered index, so OK on a hovered "Keep waiting" could Stop).
// - The question must not take the remote from an open subtitle-timing panel or track sheet.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tv, film, said, starve } = require('./helpers/tv-page');

const ASKS = 'Nothing has arrived for a minute';
const playing = () => { const t = tv(); film(t); t.tick(300); return Object.assign(t, { film: () => t.run('media.id') }); };
const stuck = () => { const t = playing(); starve(t, 64); assert.equal(said(t)[0], ASKS); return t; };

test('removed card: OK does what the focused button says, after a hover', () => {
  for (const [key, hovered, does] of [[null, 'rm-pair', 'pair'], ['RIGHT', 'rm-later', 'later']]) {
    const t = playing(), did = t.w.__did = [];
    t.run("showRemovedOver('revoked'); pairAgainOverFilm = function () { __did.push('pair'); }; hideRemovedOver = function () { __did.push('later'); };");
    if (key) t.press(key);
    t.el(hovered).focus(); // the pointer went over the other one
    t.press('OK');
    assert.deepEqual(did, [does]);
  }
});

test('question: OK on a hovered Keep waiting keeps waiting, never stops', () => {
  const t = stuck(); t.press('RIGHT'); assert.equal(t.focus(), 'wait-stop');
  t.el('wait-keep').focus(); // then the pointer hovered Keep waiting
  t.press('OK');
  assert.equal(t.film(), 'm1'); assert.notEqual((said(t) || [])[0], ASKS, 'it asks again in a minute, not now');
});

test('the question does not take Left/Right/OK from an open timing panel', () => {
  const t = stuck(); t.run('openTiming()');
  t.press('RIGHT');
  assert.equal(t.run('media.subDelay'), 0.1, 'Right moved the subtitles');
  t.press('OK'); assert.equal(t.run('timingOpen'), false, 'OK kept them');
  assert.equal(t.film(), 'm1'); assert.equal(said(t)[0], ASKS, 'nobody answered the question');
});

test('the question does not take the remote from an open panel when it starts asking', () => {
  const t = playing(); t.run("media.audioCatalog = [{ id: 'source-audio-0', lang: 'en', selected: true }, { id: 'source-audio-1', lang: 'fr' }]; openTrackMenu('audio')"); t.tick(1100); const row = t.w.document.activeElement;
  starve(t, 64);
  assert.equal(t.w.document.activeElement, row, 'the list keeps its row focused');
  const u = playing(); u.run('openTiming()'); starve(u, 64);
  u.press('RIGHT'); assert.equal(u.run('media.subDelay'), 0.1);
});

// Streaming assessment 2026-12-21, X1: the Episodes list is a panel like the other two. While it is open the question waits.
test('the question does not take Up/Down/Left/Right/OK from the open Episodes list', () => {
  const t = stuck(); t.run('openEpisodes()');
  t.press('RIGHT'); t.press('OK'); // Right then OK stopped the film; OK alone answered Keep waiting
  assert.ok(t.sent.some((m) => m[0] === 'episodes'), 'OK picks the episode');
  assert.equal(t.film(), 'm1', 'the film is not stopped');
});
test('the question does not take focus from the open Episodes list, and gets the remote once it closes', () => {
  const t = playing(); t.run('openEpisodes()'); const row = t.w.document.activeElement;
  starve(t, 64);
  assert.equal(t.w.document.activeElement, row, 'the list keeps its row focused');
  t.press('BACK'); t.press('DOWN'); t.press('RIGHT'); t.press('OK');
  assert.equal(t.film(), null, 'with the list closed, Right then OK is the question\'s Stop again');
});
