'use strict';
// TV v5, step T3: the player (assessment-2026-12/tv-redesign/v5, DECISION.md notes of 2026-12-08) and the
// TV-lens findings on it (assessment-2026-12/ui-ux-review.md #10): no on-screen transport in remote
// mode, the Magic Remote pointer shows it, Back asks before stopping, a loading indicator, and the
// controls hide while a film plays even with a control focused.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const markup = source.slice(source.indexOf('</style>'), source.indexOf('<script', source.indexOf('</style>')));
const KEY = { OK: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, BACK: 461 };

function player({ paused = false } = {}) {
  const doc = { activeElement: null, listeners: {} };
  const els = {};
  const el = (id) => els[id] || (els[id] = { id, textContent: '', className: '', hidden: false, style: {}, children: [], innerHTML: '',
    focus() { doc.activeElement = this; }, blur() { if (doc.activeElement === this) doc.activeElement = null; },
    click() { if (this.onclick) this.onclick(); }, appendChild(c) { this.children.push(c); }, setAttribute() {} });
  doc.addEventListener = (t, fn) => { doc.listeners[t] = fn; };
  doc.createElement = () => ({ children: [], appendChild(c) { this.children.push(c); }, setAttribute() {}, focus() { doc.activeElement = this; } });
  doc.body = el('body');
  let now = 0; const timers = [];
  const calls = [];
  const ctx = { document: doc, el, window: {}, upNextUp: false, KEY_OVERRIDE: null, SpritzTrackMenu: require('../webos-receiver/track-menu'),
    media: { id: 'film', title: 'Show.S01E02.mp4', autoplay: !paused }, video: { currentTime: 962, paused, ended: false, readyState: 4 },
    pendingMetadataLoad: null, uiTimer: null, trackInventory: { audio: [{ id: 'a', selected: true }], subtitles: [] },
    filmDuration: () => 2532, filmTime: (t) => t, bufferedUntil: () => 1500, relativeSeekBase: () => 962,
    togglePlayback() { calls.push('toggle'); }, requestPlayback(p) { calls.push(p ? 'play' : 'pause'); }, seekTo(t) { calls.push('seek:' + t); },
    stop() { calls.push('stop'); }, hidePairing() {}, idleNav: () => false, selectMediaTrack() {},
    Date: { now: () => now },
    setTimeout(fn, ms) { timers.push({ fn, at: now + ms }); return timers.length; }, clearTimeout(i) { if (timers[i - 1]) timers[i - 1].fn = null; } };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('var trackInventory ='), source.indexOf('\nfunction selectMediaTrack')), ctx);
  vm.runInContext(source.slice(source.indexOf('/* ---- overlay'), source.indexOf('/* appinfo disables')), ctx);
  const press = (code) => doc.listeners.keydown({ keyCode: code, target: doc.activeElement, preventDefault() {}, stopPropagation() {} });
  const advance = (ms) => { now += ms; for (const t of timers) if (t.fn && t.at <= now) { const f = t.fn; t.fn = null; f(); } };
  return { ctx, el, doc, calls, press, advance };
}

test('remote mode has no on-screen transport: "Audio & subtitles", and "Episodes" when the Mac sent a list', () => {
  assert.match(markup, /<button id="tracks-choice"[^>]*>Audio &amp; subtitles<\/button>/);
  for (const id of ['seek-back', 'play-pause', 'seek-forward']) assert.match(markup, new RegExp(`<button id="${id}"[^>]*class="[^"]*pointer-only`), id);
  assert.doesNotMatch(markup, /id="audio-choice"|id="subtitle-choice"/);
  const p = player();
  assert.deepEqual([...p.ctx.controlIds], ['tracks-choice', 'episodes-choice']);
  assert.match(markup, /<button id="episodes-choice" type="button" hidden>Episodes<\/button>/, 'hidden until there is a list');
});

test('Down reaches Audio & subtitles; OK opens it; Back returns to the control', () => {
  const p = player();
  p.press(KEY.DOWN); assert.equal(p.doc.activeElement.id, 'tracks-choice');
  p.press(KEY.OK); assert.equal(p.el('track-panel').hidden, false);
  p.press(KEY.BACK); assert.equal(p.el('track-panel').hidden, true); assert.equal(p.doc.activeElement.id, 'tracks-choice');
  assert.deepEqual(p.calls, []);
});

test('Back asks before stopping: the first press says how, the second within a few seconds stops', () => {
  const p = player();
  p.press(KEY.BACK);
  assert.deepEqual(p.calls, [], 'one Back stopped the film');
  assert.match(p.el('notice-back').textContent, /Press Back again to stop/);
  assert.equal(p.el('notice-back').hidden, false);
  p.advance(5000);
  assert.equal(p.el('notice-back').hidden, true);
  p.press(KEY.BACK); assert.deepEqual(p.calls, [], 'an old first press still counted');
  p.press(KEY.BACK); assert.deepEqual(p.calls, ['stop']);
});

test('the Magic Remote pointer brings up back-30 / play-pause / forward-30; an arrow key hides them again', () => {
  const p = player();
  p.doc.listeners.mousemove({});
  assert.match(p.el('ui').className, /\bshow\b/); assert.match(p.el('ui').className, /\bpointer\b/);
  p.el('seek-forward').click(); assert.deepEqual(p.calls, ['seek:992']);
  p.advance(1000); // past seekBy's settle window: a press this close to the click would coalesce with it
  p.press(KEY.LEFT);
  assert.doesNotMatch(p.el('ui').className, /\bpointer\b/);
  assert.deepEqual(p.calls, ['seek:992', 'seek:932'], 'the arrow still seeks as it always has');
});

test('while a film plays the controls hide after 5 s even with a control focused; paused, they stay', () => {
  const p = player();
  p.press(KEY.DOWN); p.advance(5100);
  assert.doesNotMatch(p.el('ui').className, /\bshow\b/);
  assert.equal(p.doc.activeElement, null, 'focus stayed on a hidden control');
  const q = player({ paused: true });
  q.press(KEY.DOWN); q.advance(10000);
  assert.match(q.el('ui').className, /\bshow\b/);
});

test('loading: nothing for 0.7 s, then a spinner, then one line after 5 s (D5)', () => {
  const L = require('../webos-receiver/loading.js');
  const waiting = { wantPlay: true, readyState: 1, ended: false };
  assert.equal(L.view(waiting, 0, 600), 'none');
  assert.equal(L.view(waiting, 0, 800), 'ring');
  assert.equal(L.view(waiting, 0, 5200), 'ring+line');
  assert.equal(L.view({ ...waiting, readyState: 3 }, 0, 9000), 'none', 'enough data is not loading');
  assert.equal(L.view({ ...waiting, wantPlay: false }, 0, 9000), 'none', 'paused on purpose is not loading');
  assert.equal(L.view({ ...waiting, ended: true }, 0, 9000), 'none');
  assert.match(source, /<script src="loading.js"><\/script>/);
});

test('a playback error is its own screen, and Back leaves it for home instead of quitting the app', () => {
  const p = player();
  p.ctx.showFailure('Show.S01E02.mp4', 'Playback error 4 — MEDIA_ERR_SRC_NOT_SUPPORTED');
  assert.equal(p.el('fail').hidden, false);
  assert.equal(p.el('fail-title').textContent, 'Show.S01E02.mp4');
  assert.match(p.el('fail-code').textContent, /Playback error 4/);
  p.ctx.media = { id: null };
  p.el('stage').style.display = 'block';
  let quit = 0; p.ctx.window.webOS = { platformBack() { quit++; } };
  p.press(KEY.BACK);
  assert.equal(quit, 0); assert.deepEqual(p.calls, ['stop']);
});

test('a second media error after the film is released keeps its name, and an empty message leaves no dangling dash', () => {
  // Measured on the LG 2026-12-08: the element fired `error` again after the handler had cleared
  // `media`, and the screen went from the film's name to "This film" and "Playback error 3 —".
  const p = player();
  p.ctx.macLinked = true; // the Mac is still there: this is the file's error (audit #9 covers the Mac going away)
  p.ctx.showPlaybackError('Show.S01E02.mp4', { code: 3, message: '' });
  assert.equal(p.el('fail-title').textContent, 'Show.S01E02.mp4');
  assert.equal(p.el('fail-code').textContent, 'Playback error 3');
  p.ctx.showPlaybackError(null, { code: 3, message: '' });
  assert.equal(p.el('fail-title').textContent, 'Show.S01E02.mp4');
  p.ctx.showPlaybackError('Show.S01E02.mp4', { code: 4, message: 'MEDIA_ERR_SRC_NOT_SUPPORTED' });
  assert.equal(p.el('fail-code').textContent, 'Playback error 4 — MEDIA_ERR_SRC_NOT_SUPPORTED');
  assert.match(source, /if \(name === 'error'\) \{\s*var e = video\.error \|\| \{\};\s*showPlaybackError\(media\.title, e\);/);
});
