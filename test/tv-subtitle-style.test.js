'use strict';
/* Subtitle styles on the TV, part 3 of the new player (mockup tv-redesign/up-to-par, "substyle"): five sizes and four
 * presets, tried live on the film's own subtitles. OK keeps, Back undoes; one style for every film. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const KEY = { OK: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, BACK: 461 };
const Style = (() => { try { return require('../webos-receiver/subtitle-style'); } catch (e) { return {}; } })();
const Scroll = require('../webos-receiver/card-scroll'), Settings = require('../webos-receiver/settings-card');
const AUDIO = [{ id: 'a0', lang: 'en', selected: true, channels: 6 }];
const SUBS = [{ id: 's0', lang: 'en', selected: true, readyState: 2 }, { id: 's1', lang: 'fr' }];

function player({ audio = AUDIO, subtitles = SUBS, episodes = true, timing = true, stored = {} } = {}) {
  const doc = { activeElement: null, listeners: {} }, els = {}, calls = [];
  const node = (id) => ({ id, textContent: '', className: '', hidden: false, style: {}, children: [], scrollTop: 0,
    focus() { doc.activeElement = this; if (this.onfocus) this.onfocus(); }, blur() { if (doc.activeElement === this) doc.activeElement = null; },
    click() { if (this.onclick) this.onclick(); }, appendChild(c) { this.children.push(c); }, setAttribute() {}, addEventListener(t, fn) { if (t === 'click') this.onclick = fn; },
    set innerHTML(_) { this.children = []; }, get innerHTML() { return ''; } });
  const el = (id) => els[id] || (els[id] = node(id));
  for (const id of ['track-panel', 'ep-panel', 'set-panel', 'style-panel']) el(id).hidden = true;
  doc.addEventListener = (t, fn) => { doc.listeners[t] = fn; };
  doc.createElement = () => node('');
  doc.body = el('body');
  const ctx = { document: doc, el, window: {}, upNextUp: false, SpritzTrackMenu: require('../webos-receiver/track-menu'), SpritzEpisodeList: require('../webos-receiver/episode-list'),
    SpritzSubtitleStyle: Style, localStorage: { getItem: (k) => (k in stored ? stored[k] : null), setItem: (k, v) => { stored[k] = String(v); } },
    SpritzCardScroll: Scroll, SpritzSettingsCard: Settings, media: { id: 'film', title: 'Show.S01E02.mp4', autoplay: true }, video: { currentTime: 10, paused: false, ended: false, readyState: 4 },
    pendingMetadataLoad: null, uiTimer: null, filmDuration: () => 100, filmTime: (t) => t, bufferedUntil: () => 50, relativeSeekBase: () => 10,
    togglePlayback() { calls.push('toggle'); }, requestPlayback() {}, seekTo(t) { calls.push('seek:' + t); }, stop() { calls.push('stop'); }, hidePairing() {}, idleNav: () => false,
    selectMediaTrack: (kind, id) => calls.push(kind + ':' + id), sendAsk: () => ({ req: null }), episodeState: () => null, Date: { now: () => 0 }, setTimeout: () => 0, clearTimeout() {} };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('var trackInventory ='), source.indexOf('\nfunction selectMediaTrack')), ctx);
  vm.runInContext(source.slice(source.indexOf('/* Episodes sheet'), source.indexOf('/* end Episodes sheet */')), ctx);
  vm.runInContext(source.slice(source.indexOf('/* ---- overlay'), source.indexOf('/* appinfo disables')), ctx);
  ctx.timingOption = () => (timing ? { timing: '0.0 s' } : null);
  ctx.openTiming = () => calls.push('timing');
  ctx.trackInventory = { audio, subtitles };
  if (episodes) ctx.episodesList({ mediaId: 'film', show: 'Show', season: 'Season 1', now: 1, items: [{ n: 1, label: 'Episode 1' }, { n: 2, label: 'Episode 2 \u00b7 The Long Title Of It' }, { n: 3, label: 'Episode 3' }] });
  const press = (...codes) => codes.forEach((c) => doc.listeners.keydown({ keyCode: c, target: doc.activeElement, preventDefault() {}, stopPropagation() {} }));
  const text = (n) => (n.textContent || '') + n.children.map(text).join('');
  const open = () => ['track-panel', 'ep-panel', 'set-panel', 'style-panel'].filter((id) => !el(id).hidden);
  return { stored, css: () => el('cue-style').textContent, ctx, el, calls, press, text, open, doc, here: () => text(doc.activeElement), on: () => doc.activeElement && doc.activeElement.id, stage: () => String(el('stage').className).split(' ') };
}

const openStyle = (p) => p.press(KEY.UP, KEY.OK, KEY.UP, KEY.UP, KEY.UP, KEY.OK); // the icon, the card; up past Off and timing

test('Size and colours is above Timing, both always in view, each with what it is at', () => {
  const p = player();
  p.press(KEY.UP, KEY.OK);
  assert.deepEqual(p.el('track-foot').children.map(p.text), ['Size and coloursMedium', 'Timing0.0 s']);
  const q = player({ timing: false });
  q.press(KEY.UP, KEY.OK);
  assert.deepEqual(q.el('track-foot').children.map(q.text), ['Size and coloursMedium'], 'no timing for a track the Mac does not serve');
});

test('it opens on the saved size, and moving tries each one on the film', () => {
  const p = player();
  openStyle(p);
  assert.deepEqual(p.open(), ['style-panel']);
  assert.equal(p.el('style-size-name').textContent, 'Medium'); assert.equal(p.el('style-preset-name').textContent, 'White on black');
  assert.equal(p.doc.activeElement, p.el('style-sizes').children[2]);
  assert.equal(p.css(), '', 'nothing changed: the TV draws them its own way');
  p.press(KEY.RIGHT, KEY.RIGHT);
  assert.match(p.css(), /font-size:86px/); assert.equal(p.el('style-size-name').textContent, 'Largest');
  p.press(KEY.RIGHT); assert.equal(p.doc.activeElement, p.el('style-sizes').children[4], 'stops at the end');
  assert.match(p.el('style-sizes').children[2].className, /\bon\b/, 'the tick stays on what is saved');
  assert.deepEqual(p.stored, {});
});

test('OK keeps and stays; Back undoes what was not kept and goes up one level', () => {
  const p = player();
  openStyle(p);
  p.press(KEY.RIGHT, KEY.OK);
  assert.match(p.el('style-sizes').children[3].className, /\bon\b/); assert.deepEqual(p.open(), ['style-panel']);
  p.press(KEY.DOWN, KEY.RIGHT, KEY.RIGHT);
  assert.match(p.css(), /font-size:68px/); assert.match(p.css(), /color:#ffe600/);
  p.press(KEY.BACK);
  assert.match(p.css(), /font-size:68px/); assert.doesNotMatch(p.css(), /#ffe600/, 'yellow was only tried');
  assert.deepEqual(p.open(), ['track-panel']); assert.equal(p.here(), 'Size and coloursLarge', 'the size just kept');
  p.press(KEY.BACK); assert.deepEqual(p.open(), []); assert.equal(p.on(), 'tracks-choice');
});

test('leaving a row without OK puts that row back', () => {
  const p = player();
  openStyle(p);
  p.press(KEY.RIGHT, KEY.DOWN);
  assert.equal(p.css(), ''); assert.equal(p.el('style-size-name').textContent, 'Medium');
  assert.equal(p.doc.activeElement, p.el('style-presets').children[0]);
  p.press(KEY.DOWN); assert.equal(p.doc.activeElement, p.el('style-presets').children[0]);
});

test('the style is the same for every film, and a broken note falls back to the usual one', () => {
  const p = player(); openStyle(p); p.press(KEY.LEFT, KEY.OK);
  const next = player({ stored: p.stored }); next.ctx.loadCueStyle(); assert.match(next.css(), /font-size:42px/);
  for (const bad of ['{', 'null', '{"size":9,"preset":-1}', '{"size":"2","preset":{}}']) {
    const b = player({ stored: { 'spritz.subtitleStyle': bad } }); b.ctx.loadCueStyle(); assert.equal(b.css(), '', bad);
  }
});

test('the pointer: a click keeps that one', () => {
  const p = player(); openStyle(p);
  p.el('style-presets').children[3].click();
  assert.match(p.css(), /background:transparent/); assert.match(p.css(), /text-shadow/); assert.match(p.stored['spritz.subtitleStyle'], /"preset":3/);
});

test('from the Settings card, Back still goes up one level at a time', () => {
  const p = player();
  p.press(KEY.UP, KEY.RIGHT, KEY.RIGHT, KEY.OK, KEY.OK, KEY.UP, KEY.UP, KEY.UP, KEY.OK); assert.deepEqual(p.open(), ['style-panel']);
  p.press(KEY.BACK); assert.deepEqual(p.open(), ['track-panel']);
  p.press(KEY.BACK); assert.deepEqual(p.open(), ['set-panel']);
});

test('a new film takes the card with it, and what was only tried', () => {
  const p = player(); openStyle(p); p.press(KEY.RIGHT);
  assert.equal(p.ctx.filmPanelOpen(), true);
  p.ctx.dropFilmPanels(); assert.deepEqual(p.open(), []); assert.equal(p.ctx.filmPanelOpen(), false); assert.equal(p.css(), '');
});

test('the controls, the moved subtitles and the marked icon stay as in the other cards', () => {
  const p = player(); openStyle(p);
  assert.ok(p.stage().includes('has-card')); assert.match(p.el('tracks-choice').className, /\bopen\b/);
});

/* Chrome keeps the old wrapping of a line that is already on screen when its width changes once; a second change re-wraps it. */
test('a line already on screen is given its new width twice, both ways, so it wraps again', () => {
  const p = player(), widths = []; let size = 100;
  const line = { get size() { return size; }, set size(v) { size = v; widths.push(v); } };
  p.ctx.video.textTracks = [{ mode: 'showing', activeCues: [line], addEventListener() {}, removeEventListener() {} }];
  p.press(KEY.UP, KEY.OK);
  assert.equal(widths.length, 2); assert.notEqual(widths[0], 50); assert.equal(widths[1], 50);
  p.press(KEY.BACK);
  assert.equal(widths.length, 4); assert.notEqual(widths[2], 100); assert.equal(widths[3], 100);
});
