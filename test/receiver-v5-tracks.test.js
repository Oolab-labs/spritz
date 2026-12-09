'use strict';
// TV v5, step T4: the tracks sheet (assessment-2026-12/tv-redesign/v5 states tracks, subsloading,
// subserror). The two-tab panel becomes one bottom sheet with Audio and Subtitles side by side; the
// rows still come from track-menu.js as they are. Subtitle progress and failure are notice cards with
// a title and one line under it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const markup = source.slice(source.indexOf('</style>'), source.indexOf('<script', source.indexOf('</style>')));
const KEY = { OK: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, BACK: 461 };

function sheet(inventory) {
  const doc = { activeElement: null, listeners: {} };
  const els = {};
  const make = (id) => ({ id, textContent: '', className: '', hidden: false, style: {}, children: [], scrollTop: 0,
    focus() { doc.activeElement = this; if (this.onfocus) this.onfocus(); }, blur() { if (doc.activeElement === this) doc.activeElement = null; },
    click() { if (this.onclick) this.onclick(); }, appendChild(c) { this.children.push(c); c.parent = this; }, setAttribute() {},
    set innerHTML(_) { this.children = []; }, get innerHTML() { return ''; } });
  const el = (id) => els[id] || (els[id] = make(id));
  doc.addEventListener = (t, fn) => { doc.listeners[t] = fn; };
  doc.createElement = () => make('');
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
  ctx.trackInventory = inventory || {
    audio: [{ id: 'a1', lang: 'en', selected: true }, { id: 'a2', lang: 'en', title: 'Commentary' }, { id: 'a3', lang: 'ja' }],
    subtitles: [{ id: 's1', lang: 'en', title: 'English', selected: true, readyState: 1 }, { id: 's2', lang: 'en', title: 'SDH' }],
  };
  const press = (code) => doc.listeners.keydown({ keyCode: code, target: doc.activeElement, preventDefault() {}, stopPropagation() {} });
  const text = (node) => (node.textContent || '') + node.children.map(text).join('');
  return { ctx, el, doc, selected, press, text };
}

test('the sheet has Audio and Subtitles side by side, and no tabs or close button', () => {
  assert.match(markup, /id="track-panel"[^>]*class="sheet"/);
  assert.match(markup, /id="track-audio-options"/);
  assert.match(markup, /id="track-subtitle-options"/);
  assert.doesNotMatch(markup, /id="track-audio-tab"|id="track-subtitle-tab"|id="track-close"|class="panel-tabs"/);
});

test('opening paints both columns and focuses the selected audio row', () => {
  const s = sheet();
  s.ctx.openTrackMenu('audio');
  assert.equal(s.el('track-audio-options').children.length, 3);
  assert.equal(s.el('track-subtitle-options').children.length, 3, 'Off plus two subtitle tracks');
  assert.equal(s.doc.activeElement, s.el('track-audio-options').children[0]);
});

test('Right and Left move between the columns, landing on that column\'s selected row', () => {
  const s = sheet();
  s.ctx.openTrackMenu('audio');
  s.press(KEY.DOWN);
  assert.equal(s.doc.activeElement, s.el('track-audio-options').children[1]);
  s.press(KEY.RIGHT);
  assert.equal(s.doc.activeElement, s.el('track-subtitle-options').children[1], 'English is selected, after Off');
  s.press(KEY.LEFT);
  assert.equal(s.doc.activeElement, s.el('track-audio-options').children[0]);
  s.press(KEY.RIGHT); s.press(KEY.UP); s.press(KEY.OK);
  assert.deepEqual(s.selected, ['subtitle:off']);
  assert.equal(s.el('track-panel').hidden, true);
});

test('a row carries a check when selected, and its detail from track-menu.js beside the name', () => {
  const s = sheet();
  s.ctx.openTrackMenu('audio');
  const english = s.el('track-subtitle-options').children[1];
  assert.ok(english.children.some((c) => c.className === 'check'), 'selected row has a check');
  assert.match(s.text(english), /English/);
  assert.match(s.text(english), /Preparing…/);
  const sdh = s.el('track-subtitle-options').children[2];
  assert.ok(!sdh.children.some((c) => c.className === 'check' && !c.hidden && c.textContent), 'unselected row has no check');
  assert.match(s.text(s.el('track-audio-options').children[1]), /Commentary/);
});

test('the pointer can pick a row in the other column directly', () => {
  const s = sheet();
  s.ctx.openTrackMenu('audio');
  s.el('track-subtitle-options').children[2].click();
  assert.deepEqual(s.selected, ['subtitle:s2']);
});

test('subtitle progress and failure are notice cards: a title and one line under it', () => {
  const s = sheet();
  s.ctx.subtitleNotice('loading', 'English');
  assert.match(s.text(s.el('err')), /^Preparing subtitles…English$/);
  s.ctx.subtitleNotice('unavailable');
  assert.equal(s.text(s.el('err')), 'Subtitles unavailableSelect the track again to retry.');
  s.ctx.subtitleNotice('');
  assert.equal(s.el('err').children.length, 0);
  assert.equal(s.el('err').textContent, '');
  // Every subtitle message in the page goes through the card, not raw text.
  assert.doesNotMatch(source, /el\('err'\)\.textContent = '(Preparing|Loading|Subtitles|No subtitle)/);
  assert.doesNotMatch(source, /el\('err'\)\.textContent = state ===/);
});

test('closing the sheet returns focus to Audio & subtitles only after the controls are visible again', () => {
  // Measured on the LG 2026-12-08: Back closed the sheet and focus fell to the page, because the
  // control was still under `#ui.sheet` (visibility: hidden) when it was focused, and a hidden
  // element cannot take focus.
  const s = sheet();
  const control = s.el('tracks-choice');
  control.focus = function () { if (!/\bsheet\b/.test(s.el('ui').className)) s.doc.activeElement = this; };
  s.ctx.openTrackMenu('audio');
  assert.match(s.el('ui').className, /\bsheet\b/);
  s.press(KEY.BACK);
  assert.equal(s.el('track-panel').hidden, true);
  assert.equal(s.doc.activeElement, control);
});

test('the paused glyph does not sit on the sheet\'s edge while it is open', () => {
  // Seen on the LG 2026-12-08: the glyph is centred at 44% of the screen and the sheet starts there.
  const s = sheet();
  s.ctx.openTrackMenu('audio');
  assert.equal(s.el('bigstate').style.visibility, 'hidden');
  s.press(KEY.BACK);
  assert.equal(s.el('bigstate').style.visibility, '');
});
