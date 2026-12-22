'use strict';
// CH+ / CH− change episode during a film (scope SCOPE-tv-episode-keys-2026-12-21, mockup tv-redesign/episode-keys).
// One press asks the Mac what is next and shows the card; a second press of the same key within 4 s plays it, so a
// stray press never ends the film. Nothing to go to: one line, gone after 3 s.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { tv, film, said } = require('./helpers/tv-page');
const E = require('../webos-receiver/episode-keys');

test('one press asks the Mac and shows the card at once; the answer fills in the name', () => {
  const s = E.create();
  assert.deepEqual(E.press(s, 'next', 1000), { dir: 'next', go: false });
  assert.deepEqual(E.view(s, 1000), { kind: 'asking', t: 'Next episode\u2026', h: '' });
  E.answer(s, { dir: 'next', title: 'Haunted Hotel · S02E08' }, 1100);
  assert.deepEqual(E.view(s, 1100), { kind: 'offer', t: 'Next: Haunted Hotel · S02E08', h: 'Press CH+ again to play' });
  assert.equal(E.view(s, 5099).kind, 'offer');
  assert.equal(E.view(s, 5100), null, 'gone 4 s after the answer, and nothing was played');
});

test('a second press of the same key within 4 s plays it; the card says it is starting until the film loads', () => {
  const s = E.create();
  E.press(s, 'next', 0); E.answer(s, { dir: 'next', title: 'S02E08' }, 50);
  assert.deepEqual(E.press(s, 'next', 2000), { dir: 'next', go: true });
  assert.deepEqual(E.view(s, 2000), { kind: 'starting', t: 'Starting S02E08\u2026', h: '' });
  assert.equal(E.press(s, 'next', 2500), null, 'more presses while starting do nothing');
  E.loaded(s);
  assert.equal(E.view(s, 2600), null, 'the new film arriving takes the card down');
});

test('a second press after the card has gone asks again instead of playing', () => {
  const s = E.create();
  E.press(s, 'next', 0); E.answer(s, { dir: 'next', title: 'S02E08' }, 0);
  assert.deepEqual(E.press(s, 'next', 4000), { dir: 'next', go: false });
});

test('a second press before the Mac has answered does nothing: you cannot play an episode you have not seen named', () => {
  const s = E.create();
  E.press(s, 'next', 0);
  assert.equal(E.press(s, 'next', 300), null);
  assert.equal(E.view(s, 300).kind, 'asking');
});

test('the other key swaps the card to that direction', () => {
  const s = E.create();
  E.press(s, 'next', 0); E.answer(s, { dir: 'next', title: 'S02E08' }, 0);
  assert.deepEqual(E.press(s, 'prev', 1000), { dir: 'prev', go: false });
  E.answer(s, { dir: 'next', title: 'late answer for next' }, 1050);
  assert.equal(E.view(s, 1050).kind, 'asking', 'an answer for the other direction is ignored');
  E.answer(s, { dir: 'prev', title: 'S02E06' }, 1100);
  assert.deepEqual(E.view(s, 1100), { kind: 'offer', t: 'Previous: S02E06', h: 'Press CH\u2212 again to play' });
});

test('nothing to go to: one line for 3 s, and pressing again just asks again', () => {
  const s = E.create();
  E.press(s, 'next', 0); E.answer(s, { dir: 'next', none: true }, 100);
  assert.deepEqual(E.view(s, 100), { kind: 'none', t: 'This is the last episode', h: '' });
  assert.equal(E.view(s, 3100), null);
  const p = E.create();
  E.press(p, 'prev', 0); E.answer(p, { dir: 'prev', none: true }, 0);
  assert.equal(E.view(p, 0).t, 'This is the first episode');
  assert.deepEqual(E.press(p, 'prev', 500), { dir: 'prev', go: false });
});

test('a Mac that never answers: the asking card goes after 4 s', () => {
  const s = E.create();
  E.press(s, 'next', 0);
  assert.equal(E.view(s, 4000), null);
  const t = E.create();
  E.press(t, 'next', 0); E.answer(t, { dir: 'next', title: 'X' }, 0); E.press(t, 'next', 100);
  assert.equal(E.view(t, 15099).kind, 'starting');
  assert.equal(E.view(t, 15100), null, 'a start that never arrives lets go after 15 s');
});

// The TV page: CH+ / CH− (webOS 33 / 34) during a film send `episode`; the Mac's answer and the next `load` paint the
// card. Not on the ready screen, not in the picker.
function page() {
  const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
  return html;
}
test('the TV wires it', () => {
  const html = page();
  assert.match(html, /<script src="episode-keys\.js"><\/script>/);
  assert.match(html, /CHUP: 33, CHDOWN: 34/);
  assert.match(html, /if \(m\.type === 'episode'\) return void episodeAnswer\(m\);/);
  const trust = fs.readFileSync(path.join(__dirname, '../webos-receiver/receiver-trust.js'), 'utf8');
  assert.match(trust, /'episode': 1/, 'the Mac may send it once authenticated');
});

const asked = (t) => t.sent.filter((m) => m[0] === 'episode').map((m) => [m[1].dir, m[1].go]);

test('during a film: CH+ twice plays the next episode, and the message shows each step', () => {
  const t = tv(); film(t);
  t.press('CHUP');
  assert.deepEqual(asked(t), [['next', false]]);
  assert.deepEqual(said(t), ['Next episode\u2026', '\u00a0'], 'the second line has its place already: the box does not grow with the answer');
  t.msg({ type: 'episode', dir: 'next', title: 'Show · S02E08' });
  assert.deepEqual(said(t), ['Next: Show · S02E08', 'Press CH+ again to play']);
  t.tick(1500); t.press('CHUP');
  assert.deepEqual(asked(t)[1], ['next', true]);
  assert.equal(said(t)[0], 'Starting Show · S02E08\u2026');
  film(t, 'm2');
  assert.equal(said(t), null);
});

test('not on the ready screen, and not while the picker is open', () => {
  const t = tv(); t.sent.length = 0;
  t.press('CHDOWN');
  assert.deepEqual(asked(t), []);
  film(t); t.run("openTrackMenu('subtitle')");
  t.press('CHUP');
  assert.deepEqual(asked(t), [], 'the picker keeps the remote');
});
