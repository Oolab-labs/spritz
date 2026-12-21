'use strict';
// The minimal audio & subtitles picker (mockup tracks-minimal, approved 2026-12-21; replaces sheet A). On a
// 34-track season pack the old sheet was 36 rows, Timing 35 presses down, with codes ("ENG"), boxed tags and
// format details. Now: a narrow panel on the right, language names only, Off and your languages first, a gap,
// every other language A-Z, then Subtitle timing. The list wraps, so Subtitle timing is two presses from the top.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const menu = require('../webos-receiver/track-menu');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const KEY = { OK: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, BACK: 461 };

// The real E03 pack, as the TV received it on 2026-12-21: 3-letter codes, the code as the title, variants only
// in the title ("Simplified"), or not at all ("SPA · 2").
const REAL = [['eng', 'ENG'], ['eng', 'SDH (SDH)'], ['ara', 'ARA'], ['cze', 'CZE'], ['dan', 'DAN'], ['ger', 'GER'], ['gre', 'GRE'],
  ['spa', 'SPA'], ['spa', 'SPA · 2'], ['fin', 'FIN'], ['fil', 'FIL'], ['fre', 'FRE'], ['heb', 'HEB'], ['hrv', 'HRV'], ['hun', 'HUN'],
  ['ind', 'IND'], ['ita', 'ITA'], ['jpn', 'JPN'], ['kor', 'KOR'], ['may', 'MAY'], ['nor', 'NOR'], ['dut', 'DUT'], ['pol', 'POL'],
  ['por', 'POR'], ['por', 'POR · 2'], ['rum', 'RUM'], ['rus', 'RUS'], ['swe', 'SWE'], ['tha', 'THA'], ['tur', 'TUR'], ['ukr', 'UKR'],
  ['vie', 'VIE'], ['chi', 'Simplified'], ['chi', 'Traditional']];
function pack(selected = 0) {
  return REAL.map(([lang, title], i) => ({ id: 'r' + i, lang, title, selected: i === selected }));
}
const names = (m) => m.items.map((_, i) => menu.name(m, i));

test('opened: Off and your languages, a gap, every other language A-Z, then Subtitle timing', () => {
  const m = menu.open('subtitle', pack(0), { prefer: ['en-GB'], timing: '+0.0 s' });
  const n = names(m);
  assert.deepEqual(n.slice(0, 7), ['Off', 'English', 'English [CC]', 'Arabic', 'Chinese (Simplified)', 'Chinese (Traditional)', 'Croatian']);
  assert.equal(m.gapAt, 3, 'the gap sits before the A-Z part');
  const az = n.slice(3, -1);
  assert.equal(az.length, 32);
  assert.deepEqual(az.slice().sort((a, b) => a.localeCompare(b)), az, 'A-Z by what the row says');
  assert.equal(n[n.length - 1], 'Subtitle timing');
  assert.equal(menu.choice(m).id, 'r0', 'opens on the selected track');
});

test('names only: no codes, SDH reads [CC], forced reads (Forced), same-language tracks are told apart', () => {
  const n = names(menu.open('subtitle', pack(0), { prefer: ['en'] }));
  assert.equal(new Set(n).size, n.length, 'every row reads differently: ' + n.join(', '));
  for (const x of ['Spanish', 'Spanish (2)', 'Portuguese', 'Portuguese (2)', 'Chinese (Simplified)', 'Chinese (Traditional)']) assert.ok(n.includes(x), x);
  assert.ok(!n.some((x) => /\b[A-Z]{3}\b/.test(x)), 'no 3-letter codes');
  const forced = menu.open('subtitle', [{ id: 'f', lang: 'en', title: 'English Forced' }, { id: 'e', lang: 'en', title: 'English' }]);
  assert.deepEqual(names(forced).slice(1), ['English', 'English (Forced)']);
  assert.equal(menu.detail(menu.open('subtitle', pack(0)).items[1]), '', 'no grey detail beside a ready track');
});

test('the list wraps: Up from Off reaches Subtitle timing, Down from the end returns to Off', () => {
  const m = menu.open('subtitle', pack(0), { prefer: ['en'], timing: '+0.0 s' });
  menu.move(m, -1); assert.equal(menu.name(m, m.index), 'Off');
  menu.move(m, -1); assert.equal(menu.name(m, m.index), 'Subtitle timing', 'two presses from English');
  menu.move(m, 1); assert.equal(menu.name(m, m.index), 'Off');
  m.index = 20; menu.move(m, 1); assert.equal(m.index, 21, 'ordinary moves are unchanged');
});

test('your languages: the selected track, the TV language and remembered picks, by base language', () => {
  const m = menu.open('subtitle', pack(24), { prefer: ['por', 'en-GB', 'de'] });
  assert.deepEqual(m.items.slice(0, m.gapAt).map((i) => i.id), ['off', 'r0', 'r1', 'r5', 'r23', 'r24'], 'in the order of the file');
  assert.equal(menu.choice(m).id, 'r24');
  const none = menu.open('subtitle', pack(-1), {});
  assert.equal(none.gapAt, -1, 'no languages of yours: no gap');
  assert.equal(menu.name(none, 1), 'Arabic', 'straight into A-Z after Off');
  assert.deepEqual(menu.remember([], 'ger'), ['de']);
  assert.deepEqual(menu.remember(['de'], 'deu'), ['de'], 'B and T codes are one language');
  assert.deepEqual(menu.remember(['pt', 'fr'], 'de'), ['de', 'pt'], 'the last two, newest first');
});

test('audio: language names, Commentary only when the release says so', () => {
  const a = menu.open('audio', [{ id: 'a0', lang: 'eng', title: 'ENG', selected: true, channels: 6, codec: 'eac3' },
    { id: 'a1', lang: 'jpn', title: 'Japanese 5.1' }, { id: 'a2', lang: 'eng', title: 'Director Commentary' }]);
  assert.deepEqual(names(a), ['English', 'Japanese', 'English \u00b7 Commentary']);
  assert.equal(a.gapAt, -1);
});

test('the focus line: rows scroll under a fixed line, the gap counted, never above the top', () => {
  const m = menu.open('subtitle', pack(0), { prefer: ['en'], timing: '+0.0 s' });
  assert.equal(menu.scrollFor(m, 0), 0);
  assert.equal(menu.scrollFor(m, 3), 0, 'the first rows sit where they are');
  assert.equal(menu.scrollFor(m, 10), (10 - 4) * menu.ROW + menu.GAP, 'the line is the fifth row');
  assert.equal(menu.scrollFor(m, 2), 0);
});

function sheet(audio, subtitles) {
  const doc = { activeElement: null, listeners: {} };
  const els = {}, stored = {};
  const make = (id) => ({ id, textContent: '', className: '', hidden: false, style: {}, children: [], scrollTop: 0,
    focus() { doc.activeElement = this; if (this.onfocus) this.onfocus(); }, blur() {}, click() { if (this.onclick) this.onclick(); },
    appendChild(c) { this.children.push(c); c.parent = this; }, setAttribute() {}, set innerHTML(_) { this.children = []; }, get innerHTML() { return ''; } });
  const el = (id) => els[id] || (els[id] = make(id));
  doc.addEventListener = (t, fn) => { doc.listeners[t] = fn; };
  doc.createElement = (tag) => Object.assign(make(''), { tag });
  doc.body = el('body');
  const selected = [];
  const ctx = { document: doc, el, window: {}, upNextUp: false, SpritzTrackMenu: menu, navigator: { language: 'en-GB' },
    localStorage: { getItem: (k) => (k in stored ? stored[k] : null), setItem: (k, v) => { stored[k] = String(v); } },
    media: { id: 'film', title: 'Show.S02E03.mkv' }, video: { currentTime: 10, paused: false, ended: false, readyState: 4 },
    pendingMetadataLoad: null, uiTimer: null, filmDuration: () => 100, filmTime: (t) => t, bufferedUntil: () => 50,
    selectMediaTrack: (kind, id) => selected.push(kind + ':' + id), stop() {}, hidePairing() {}, idleNav: () => false,
    Date: { now: () => 0 }, setTimeout: () => 0, clearTimeout() {} };
  vm.createContext(ctx);
  vm.runInContext(html.slice(html.indexOf('var trackInventory ='), html.indexOf('\nfunction selectMediaTrack')), ctx);
  vm.runInContext(html.slice(html.indexOf('/* ---- overlay'), html.indexOf('/* appinfo disables')), ctx);
  ctx.timingOption = () => ({ timing: '+0.0 s' });
  ctx.openTiming = () => selected.push('timing'); // the page's own panel is subtitle-timing.js's, tested there
  ctx.trackInventory = { audio, subtitles: subtitles || pack(0) };
  const press = (code) => doc.listeners.keydown({ keyCode: code, target: doc.activeElement, preventDefault() {}, stopPropagation() {} });
  const rows = () => el('track-subtitle-options').children;
  const focused = () => menu.name(ctx.trackMenu, ctx.trackMenu.index);
  const text = (node) => (node.textContent || '') + node.children.map(text).join('');
  return { ctx, el, doc, selected, stored, press, rows, focused, text };
}
const ONE_AUDIO = [{ id: 'a0', lang: 'en', selected: true, channels: 6, codec: 'eac3' }];

test('the panel: one audio track means no audio column, and Left does nothing', () => {
  const s = sheet(ONE_AUDIO);
  s.ctx.openTrackMenu('subtitle');
  assert.match(s.el('track-panel').className, /\bone-audio\b/);
  assert.equal(s.rows().length, 36, 'Off, 34 languages, Subtitle timing');
  assert.equal(s.focused(), 'English');
  assert.match(s.rows()[3].className, /\bgap\b/, 'the first A-Z row carries the gap');
  assert.equal(s.text(s.rows()[2]), 'English [CC]', 'the row says the name and nothing else');
  s.press(KEY.LEFT);
  assert.equal(s.ctx.trackMenu.kind, 'subtitle');
  const two = sheet([ONE_AUDIO[0], { id: 'a1', lang: 'ja' }]);
  two.ctx.openTrackMenu('subtitle');
  assert.doesNotMatch(two.el('track-panel').className, /\bone-audio\b/);
  two.press(KEY.LEFT);
  assert.equal(two.ctx.trackMenu.kind, 'audio', 'a real choice gets its column');
  assert.equal(two.text(two.el('track-audio-options').children[0]), '\u2713English', 'no format beside the name');
});

test('the remote: Up twice and OK opens Subtitle timing; the list scrolls to keep focus on its line', () => {
  const s = sheet(ONE_AUDIO);
  s.ctx.openTrackMenu('subtitle');
  s.press(KEY.UP); s.press(KEY.UP);
  assert.equal(s.focused(), 'Subtitle timing');
  assert.equal(s.el('track-subtitle-options').scrollTop, menu.scrollFor(s.ctx.trackMenu, 35));
  s.press(KEY.OK);
  assert.deepEqual(s.selected, ['timing']);
  assert.equal(s.el('track-panel').hidden, true);
});

test('picking a language selects it, closes the panel and remembers it for next time', () => {
  const s = sheet(ONE_AUDIO);
  s.ctx.openTrackMenu('subtitle');
  s.ctx.trackMenu.index = s.ctx.trackMenu.items.findIndex((i) => i.id === 'r31'); // Vietnamese
  s.press(KEY.OK);
  assert.deepEqual(s.selected, ['subtitle:r31']);
  assert.equal(s.el('track-panel').hidden, true);
  s.ctx.trackInventory = { audio: ONE_AUDIO, subtitles: pack(0) };
  s.ctx.openTrackMenu('subtitle');
  const m = s.ctx.trackMenu;
  assert.deepEqual(m.items.slice(0, m.gapAt).map((i) => i.id), ['off', 'r0', 'r1', 'r31'], 'Vietnamese joins your languages');
});

test('the panel sits on the right, narrow, over the film, with no filled focus pill', () => {
  assert.match(html, /#track-panel\.sheet \{[^}]*right: 0;[^}]*width: 680px;/);
  assert.match(html, /#track-panel\.sheet:not\(\.one-audio\) \{[^}]*width: 1240px;/);
  assert.match(html, /#track-panel \.list button:focus \{[^}]*background: transparent;[^}]*font-weight: 700;/);
  assert.match(html, /#track-panel \.list button\.gap \{[^}]*margin-top: 30px;/);
  // The last row can still scroll up to the focus line: list height 860 less the line's 5 rows of 74.
  assert.match(html, /#track-panel \.list::after \{ content: ''; flex: 0 0 490px; \}/);
  assert.equal(860 - 5 * menu.ROW, 490);
});
