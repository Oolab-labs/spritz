'use strict';
/* The new TV player, part 1 (mockup tv-redesign/up-to-par, section 2): title top-left, icons top-right, one row at
 * the bottom with elapsed time, bar and time left. Up goes to the icons, Down returns to the bar, Back hides it all. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const css = source.slice(source.indexOf('<style'), source.indexOf('</style>')).replace(/\/\*[\s\S]*?\*\//g, '');
const markup = source.slice(source.indexOf('</style>'), source.indexOf('<script', source.indexOf('</style>')));
const KEY = { OK: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, BACK: 461 };

function player({ paused = false, audio = 1, episodes = false } = {}) {
  const doc = { activeElement: null, listeners: {} }, els = {}, calls = [], timers = [];
  let now = 0;
  const node = (id) => ({ id, textContent: '', className: '', hidden: false, style: {}, children: [], innerHTML: '',
    focus() { doc.activeElement = this; }, blur() { if (doc.activeElement === this) doc.activeElement = null; },
    click() { if (this.onclick) this.onclick(); }, appendChild(c) { this.children.push(c); }, setAttribute() {} });
  const el = (id) => els[id] || (els[id] = node(id));
  doc.addEventListener = (t, fn) => { doc.listeners[t] = fn; };
  doc.createElement = () => node('');
  doc.body = el('body');
  const tracks = Array.from({ length: audio }, (_, i) => ({ id: 'a' + i, selected: i === 0 }));
  const ctx = { document: doc, el, window: {}, upNextUp: false, SpritzTrackMenu: require('../webos-receiver/track-menu'),
    media: { id: 'film', title: 'Show.S01E02.mp4', autoplay: !paused }, video: { currentTime: 962, paused, ended: false, readyState: 4 },
    pendingMetadataLoad: null, uiTimer: null, filmDuration: () => 2532, filmTime: (t) => t, bufferedUntil: () => 1500, relativeSeekBase: () => 962,
    togglePlayback() { calls.push('toggle'); }, requestPlayback() {}, seekTo(t) { calls.push('seek:' + t); }, stop() { calls.push('stop'); },
    hidePairing() {}, idleNav: () => false, selectMediaTrack() {}, Date: { now: () => now },
    paintEpisodesButton() { el('episodes-choice').hidden = !episodes; }, openEpisodes() { calls.push('episodes'); },
    setTimeout(fn, ms) { timers.push({ fn, at: now + ms }); return timers.length; }, clearTimeout(i) { if (timers[i - 1]) timers[i - 1].fn = null; } };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('var trackInventory ='), source.indexOf('\nfunction selectMediaTrack')), ctx);
  ctx.trackInventory = { audio: tracks, subtitles: [] };
  vm.runInContext(source.slice(source.indexOf('/* ---- overlay'), source.indexOf('/* appinfo disables')), ctx);
  const press = (code) => doc.listeners.keydown({ keyCode: code, target: doc.activeElement, preventDefault() {}, stopPropagation() {} });
  const advance = (ms) => { now += ms; for (const t of timers) if (t.fn && t.at <= now) { const f = t.fn; t.fn = null; f(); } };
  return { ctx, el, calls, press, advance, on: () => doc.activeElement && doc.activeElement.id, ui: () => el('ui').className.split(' '), stage: () => String(el('stage').className).split(' ') };
}

test('Up goes to the icons; Left and Right move along only the ones on show; Down returns to the bar', () => {
  const p = player({ audio: 2, episodes: true });
  p.press(KEY.UP); assert.equal(p.on(), 'tracks-choice');
  p.press(KEY.RIGHT); assert.equal(p.on(), 'audio-choice');
  p.press(KEY.RIGHT); assert.equal(p.on(), 'episodes-choice');
  p.press(KEY.RIGHT); assert.equal(p.on(), 'settings-choice');
  p.press(KEY.RIGHT); assert.equal(p.on(), 'settings-choice', 'the row does not wrap');
  p.press(KEY.DOWN); assert.equal(p.on(), null);
  assert.ok(p.ui().includes('show'), 'Down leaves the controls up');
  p.press(KEY.RIGHT); assert.deepEqual(p.calls, ['seek:992'], 'back on the bar, the arrows seek');
});

test('one audio track has no Audio icon, and the arrows step over it', () => {
  const p = player({ audio: 1, episodes: true });
  p.press(KEY.UP); assert.equal(p.el('audio-choice').hidden, true);
  p.press(KEY.RIGHT); assert.equal(p.on(), 'episodes-choice');
  p.press(KEY.LEFT); assert.equal(p.on(), 'tracks-choice');
});

test('Down with nothing focused only shows the controls; it no longer jumps to a button', () => {
  const p = player();
  p.press(KEY.DOWN);
  assert.equal(p.on(), null); assert.ok(p.ui().includes('show')); assert.deepEqual(p.calls, []);
});

test('Back on an icon hides everything and does not ask to stop', () => {
  const p = player();
  p.press(KEY.UP); p.press(KEY.BACK);
  assert.equal(p.on(), null); assert.ok(!p.ui().includes('show'));
  assert.notEqual(p.el('notice-back').textContent, 'Press Back again to stop'); assert.deepEqual(p.calls, []);
});

test('the Audio icon opens the audio list, and Back returns to the icon it came from', () => {
  const p = player({ audio: 2 });
  p.press(KEY.UP); p.press(KEY.RIGHT); p.press(KEY.OK);
  assert.equal(p.ctx.trackMenu.kind, 'audio');
  p.press(KEY.BACK); assert.equal(p.on(), 'audio-choice');
  p.press(KEY.LEFT); p.press(KEY.OK); assert.equal(p.ctx.trackMenu.kind, 'subtitle');
  p.press(KEY.BACK); assert.equal(p.on(), 'tracks-choice');
});

test('the knob means the arrows move the film: there on the bar, gone on the icons and under the pointer', () => {
  const p = player();
  p.press(KEY.DOWN); assert.ok(p.ui().includes('act'));
  p.press(KEY.UP); assert.ok(!p.ui().includes('act'));
  p.press(KEY.DOWN); assert.ok(p.ui().includes('act'));
  p.ctx.document.listeners.mousemove({}); assert.ok(!p.ui().includes('act'));
});

test('subtitles make room while the controls are up, and go back after; a message has its own place', () => {
  const p = player();
  p.press(KEY.DOWN); assert.ok(p.stage().includes('controls'));
  p.ctx.document.listeners.mousemove({}); assert.ok(p.stage().includes('pointer'), 'the pointer controls are taller');
  p.ctx.hideUi(); assert.ok(!p.stage().includes('controls')); assert.ok(!p.stage().includes('pointer'));
  assert.match(css, /#stage\.controls video::-webkit-media-text-track-container\s*\{[^}]*transform: translateY\(-/);
  const px = (sel, prop) => +(css.match(new RegExp('\\n\\s*' + sel.replace('.', '\\.') + ' \\{[^}]*\\b' + prop + ': (\\d+)px')) || [])[1];
  assert.ok(px('.icons', 'top') + px('button', 'height') < px('.card', 'top'), 'under the icons');
  assert.match(markup, /<div id="note" class="card note" hidden/);
});

test('holding to seek hides the subtitles until the film lands', () => {
  const p = player();
  p.press(KEY.RIGHT); assert.ok(!p.stage().includes('seeking'), 'one tap leaves them');
  p.advance(100); p.press(KEY.RIGHT); assert.ok(p.stage().includes('seeking'));
  p.advance(400); assert.ok(!p.stage().includes('seeking'));
});

test('icons are named for screen readers and show the name when focused', () => {
  for (const [id, name] of [['tracks-choice', 'Subtitles'], ['audio-choice', 'Audio'], ['episodes-choice', 'Episodes']]) {
    assert.match(markup, new RegExp(`<button id="${id}" type="button"[^>]*aria-label="${name}"[^>]*>.*?<b>${name}</b></button>`), id);
  }
  assert.match(css, /\.icons button:focus b\s*\{[^}]*display: block/);
});

test('the times share one row with the bar', () => {
  assert.match(markup, /<div class="barrow"><span id="cur" class="time">[^<]*<\/span>\s*<div class="track" id="track">/);
  assert.match(css, /\.barrow\s*\{[^}]*display: flex[^}]*gap: 28px/);
  assert.doesNotMatch(css, /\.barrow > ?\.time\s*\{[^}]*width/, 'a fixed box leaves uneven space beside the times');
});

test('a message of one line has no empty second line', () => {
  assert.match(css, /#note-h:empty\s*\{\s*display: none/);
});

// Measured on the LG 2026-12-22: its font has no equal-width digits, so the bar moved 1-3 px every second.
test('the bar keeps still while the seconds change, in a font whose digits differ in width', () => {
  const p = player();
  for (const id of ['cur', 'dur']) {
    Object.defineProperty(p.el(id), 'offsetWidth', { get() { return [...this.textContent].reduce((w, c) => w + (c === '1' ? 9 : c === '4' ? 17 : 15), 0); } });
  }
  const at = (t) => { p.ctx.video.currentTime = t; p.ctx.paint(); return [p.el('cur').style.width, p.el('dur').style.width, p.el('cur').textContent]; };
  const a = at(671), b = at(684); // 11:11, 11:24
  assert.deepEqual(a.slice(0, 2), b.slice(0, 2)); assert.equal(a[0], '83px', 'the widest digit in every place'); assert.equal(b[2], '11:24');
  assert.notEqual(at(3700)[0], a[0], 'an hour adds a digit');
});

test('with the controls away, subtitles rest 110 px up, not on the edge of the screen', () => {
  assert.match(css, /(^|\n)\s*video::-webkit-media-text-track-container\s*\{[^}]*transform: translateY\(-108px\)/);
});

test('the bar keeps one size wherever the remote is; the knob says you are on it', () => {
  // Seen on the LG 2026-12-22: 12 px on the bar and 8 px on the icons, so it twitched on every Up and Down.
  const css = source.slice(source.indexOf('<style'), source.indexOf('</style>')).replace(/\/\*[\s\S]*?\*\//g, '');
  const sized = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /(^|[\s,])(\.track|#track)(\.[a-z]+)?\s*(,|$)/.test(m[1].trim()) && /(^|[;\s])height:/.test(m[2])).map((m) => m[1].trim());
  assert.deepEqual(sized, ['.track']);
});
