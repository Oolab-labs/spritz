'use strict';
// CH+ / CH− change episode during a film (scope SCOPE-tv-episode-keys-2026-12-21, mockup tv-redesign/episode-keys).
// One press asks the Mac what is next and shows the card; a second press of the same key within 4 s plays it, so a
// stray press never ends the film. Nothing to go to: one line, gone after 3 s.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const E = require('../webos-receiver/episode-keys');

test('one press asks the Mac and shows the card at once; the answer fills in the name', () => {
  const s = E.create();
  assert.deepEqual(E.press(s, 'next', 1000), { dir: 'next', go: false });
  assert.deepEqual(E.view(s, 1000), { kind: 'asking', k: 'Next episode', t: '\u2026', h: '' });
  E.answer(s, { dir: 'next', title: 'Haunted Hotel · S02E08' }, 1100);
  assert.deepEqual(E.view(s, 1100), { kind: 'offer', k: 'Next episode', t: 'Haunted Hotel · S02E08', h: 'Press CH+ again to play' });
  assert.equal(E.view(s, 5099).kind, 'offer');
  assert.equal(E.view(s, 5100), null, 'gone 4 s after the answer, and nothing was played');
});

test('a second press of the same key within 4 s plays it; the card says it is starting until the film loads', () => {
  const s = E.create();
  E.press(s, 'next', 0); E.answer(s, { dir: 'next', title: 'S02E08' }, 50);
  assert.deepEqual(E.press(s, 'next', 2000), { dir: 'next', go: true });
  assert.deepEqual(E.view(s, 2000), { kind: 'starting', k: 'Next episode', t: 'Starting S02E08\u2026', h: '' });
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
  assert.deepEqual(E.view(s, 1100), { kind: 'offer', k: 'Previous episode', t: 'S02E06', h: 'Press CH\u2212 again to play' });
});

test('nothing to go to: one line for 3 s, and pressing again just asks again', () => {
  const s = E.create();
  E.press(s, 'next', 0); E.answer(s, { dir: 'next', none: true }, 100);
  assert.deepEqual(E.view(s, 100), { kind: 'none', k: '', t: 'This is the last episode', h: '' });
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
  assert.match(html, /<div id="epcard" hidden>/);
  assert.match(html, /if \(m\.type === 'episode'\) return void episodeAnswer\(m\);/);
  const trust = fs.readFileSync(path.join(__dirname, '../webos-receiver/receiver-trust.js'), 'utf8');
  assert.match(trust, /'episode': 1/, 'the Mac may send it once authenticated');
});

function tv() {
  const html = page();
  const doc = { activeElement: null, listeners: {} };
  const els = {};
  const make = (id) => ({ id, textContent: '', className: '', hidden: true, style: {}, children: [], scrollTop: 0,
    focus() { doc.activeElement = this; }, blur() {}, click() {}, addEventListener() {}, appendChild(c) { this.children.push(c); }, setAttribute() {},
    set innerHTML(_) { this.children = []; }, get innerHTML() { return ''; } });
  const el = (id) => els[id] || (els[id] = make(id));
  doc.addEventListener = (t, fn) => { doc.listeners[t] = fn; };
  doc.createElement = () => make('');
  doc.body = el('body');
  const sent = [];
  let now = 0;
  const ctx = { document: doc, el, window: {}, upNextUp: false, SpritzTrackMenu: require('../webos-receiver/track-menu'),
    SpritzEpisodeKeys: E, media: { id: 'film', title: 'Show.S02E07.mkv' }, video: { currentTime: 10, paused: false, ended: false, readyState: 4 },
    pendingMetadataLoad: null, uiTimer: null, filmDuration: () => 100, filmTime: (t) => t, bufferedUntil: () => 50,
    selectMediaTrack() {}, stop() {}, hidePairing() {}, idleNav: () => false, send: (type, f) => sent.push([type, f]),
    Date: { now: () => now }, setTimeout: () => 0, clearTimeout() {} };
  vm.createContext(ctx);
  vm.runInContext(html.slice(html.indexOf('var trackInventory ='), html.indexOf('\nfunction selectMediaTrack')), ctx);
  vm.runInContext(html.slice(html.indexOf('/* ---- overlay'), html.indexOf('/* appinfo disables')), ctx);
  vm.runInContext(html.slice(html.indexOf('/* CH+ / CH'), html.indexOf('/* end CH+ / CH')), ctx);
  ctx.trackInventory = { audio: [{ id: 'a0', lang: 'en', selected: true }], subtitles: [] };
  ctx.send = (type, f) => sent.push([type, f]);
  ctx.sendAsk = (type, f) => (ctx.send(type, f) ? { req: null } : null); // an older Mac: no request numbers
  const press = (code) => doc.listeners.keydown({ keyCode: code, target: doc.activeElement, preventDefault() {}, stopPropagation() {} });
  return { ctx, el, sent, press, at: (t) => { now = t; } };
}

test('during a film: CH+ twice plays the next episode, and the card shows each step', () => {
  const t = tv();
  t.press(33);
  assert.deepEqual(t.sent, [['episode', { dir: 'next', go: false }]]);
  assert.equal(t.el('epcard').hidden, false);
  t.ctx.episodeAnswer({ type: 'episode', dir: 'next', title: 'Show · S02E08' });
  assert.equal(t.el('ep-t').textContent, 'Show · S02E08');
  assert.equal(t.el('ep-h').textContent, 'Press CH+ again to play');
  t.at(1500); t.press(33);
  assert.deepEqual(t.sent[1], ['episode', { dir: 'next', go: true }]);
  assert.equal(t.el('ep-t').textContent, 'Starting Show · S02E08\u2026');
  t.ctx.episodeLoaded();
  assert.equal(t.el('epcard').hidden, true);
});

test('not on the ready screen, and not while the picker is open', () => {
  const t = tv();
  t.ctx.media.id = null;
  t.press(34);
  assert.deepEqual(t.sent, []);
  t.ctx.media.id = 'film';
  t.ctx.openTrackMenu('subtitle');
  t.press(33);
  assert.deepEqual(t.sent, [], 'the picker keeps the remote');
});
