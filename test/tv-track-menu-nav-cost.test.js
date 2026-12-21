'use strict';
// Up/Down in the TV track sheet used to repaint both columns and rebuild every row, and every row's
// label() built a fresh Intl.DisplayNames (detail() calls label() again). On a release with 30 or 40
// subtitle tracks that is about 80 ICU constructions and 45 new buttons per key press, and on the TV's
// slow engine the menu lagged and presses queued. Up/Down now moves focus among the existing rows, and
// track-menu.js builds its DisplayNames once.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const menuSource = fs.readFileSync(path.join(__dirname, '../webos-receiver/track-menu.js'), 'utf8');
const KEY = { OK: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, BACK: 461 };

function sheet() {
  const doc = { activeElement: null, listeners: {}, created: 0 };
  const els = {};
  const make = (id) => ({ id, textContent: '', className: '', hidden: false, style: {}, children: [], scrollTop: 0,
    focus() { doc.activeElement = this; if (this.onfocus) this.onfocus(); }, blur() { if (doc.activeElement === this) doc.activeElement = null; },
    click() { if (this.onclick) this.onclick(); }, appendChild(c) { this.children.push(c); c.parent = this; }, setAttribute() {},
    set innerHTML(_) { this.children = []; }, get innerHTML() { return ''; } });
  const el = (id) => els[id] || (els[id] = make(id));
  doc.addEventListener = (t, fn) => { doc.listeners[t] = fn; };
  doc.createElement = () => { doc.created++; return make(''); };
  doc.body = el('body');
  const selected = [];
  const ctx = { document: doc, el, window: {}, upNextUp: false, SpritzTrackMenu: require('../webos-receiver/track-menu'),
    media: { id: 'film', title: 'Show.S01E02.mp4' }, video: { currentTime: 10, paused: false, ended: false, readyState: 4 },
    pendingMetadataLoad: null, uiTimer: null, filmDuration: () => 100, filmTime: (t) => t, bufferedUntil: () => 50,
    selectMediaTrack: (kind, id) => selected.push(kind + ':' + id), stop() {}, hidePairing() {}, idleNav: () => false,
    Date: { now: () => 0 }, setTimeout: () => 0, clearTimeout() {} };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('var trackInventory ='), source.indexOf('\nfunction selectMediaTrack')), ctx);
  vm.runInContext(source.slice(source.indexOf('/* ---- overlay'), source.indexOf('/* appinfo disables')), ctx);
  const subtitles = [];
  for (let i = 0; i < 40; i++) subtitles.push({ id: 's' + i, lang: i % 2 ? 'en' : 'ja', title: 'Track ' + i, selected: i === 0 });
  ctx.trackInventory = { audio: [{ id: 'a1', lang: 'en', selected: true }, { id: 'a2', lang: 'ja' }], subtitles };
  const press = (code) => doc.listeners.keydown({ keyCode: code, target: doc.activeElement, preventDefault() {}, stopPropagation() {} });
  return { ctx, el, doc, selected, press };
}

test('Up/Down moves focus among the existing rows without rebuilding either column', () => {
  const s = sheet();
  s.ctx.openTrackMenu('subtitle');
  const rows = s.el('track-subtitle-options').children.slice(), audioRows = s.el('track-audio-options').children.slice();
  assert.equal(s.doc.activeElement, rows[1], 'the selected track, after Off');
  const before = s.doc.created;
  s.press(KEY.DOWN); s.press(KEY.DOWN); s.press(KEY.UP);
  assert.equal(s.doc.created, before, 'no element created on Up/Down');
  assert.deepEqual(s.el('track-subtitle-options').children, rows);
  assert.deepEqual(s.el('track-audio-options').children, audioRows);
  assert.equal(s.doc.activeElement, rows[2]);
  assert.equal(s.ctx.trackMenu.index, 2);
  s.press(KEY.UP); s.press(KEY.UP);
  assert.equal(s.doc.activeElement, rows[0], 'at Off (one more Up wraps to the end: tv-track-picker-minimal.test.js)');
  s.press(KEY.OK);
  assert.deepEqual(s.selected, ['subtitle:off']);
});

test('track-menu.js builds Intl.DisplayNames once, not per label', () => {
  let built = 0;
  class DisplayNames { constructor() { built++; } of(code) { return code === 'en' ? 'English' : 'Japanese'; } }
  const sandbox = { Intl: { DisplayNames } };
  vm.createContext(sandbox);
  vm.runInContext(menuSource, sandbox);
  const api = sandbox.SpritzTrackMenu;
  const items = [];
  for (let i = 0; i < 40; i++) items.push({ id: 's' + i, lang: i % 2 ? 'en' : 'ja', title: 'Track ' + i });
  items.forEach((item) => { api.label(item); api.detail(item); });
  assert.equal(api.label(items[1]), 'English');
  assert.ok(built <= 1, 'built ' + built + ' DisplayNames for 40 rows');
});
