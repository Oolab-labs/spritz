'use strict';
// Holding Left/Right (or FF/RW) on the LG remote auto-repeats keydown at ~10-20 Hz. Each repeat used to
// run seekTo, which writes video.currentTime: a 3 s hold was 30-60 back-to-back native HLS seeks, each
// flushing the pipeline and aborting the segment fetch in flight, so the picture froze for the whole
// hold (rc19 stability hunt 3, 2026-12-09). A burst now coalesces: the first press seeks at once, the
// repeats add up and land as one seek when the key is let go.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const KEY = { LEFT: 37, RIGHT: 39, FF: 417, RW: 412 };

function player() {
  const doc = { activeElement: null, listeners: {} };
  const els = {};
  const el = (id) => els[id] || (els[id] = { id, textContent: '', className: '', hidden: false, style: {}, children: [], innerHTML: '',
    focus() { doc.activeElement = this; }, blur() { if (doc.activeElement === this) doc.activeElement = null; },
    click() { if (this.onclick) this.onclick(); }, appendChild(c) { this.children.push(c); }, setAttribute() {} });
  doc.addEventListener = (t, fn) => { doc.listeners[t] = fn; };
  doc.createElement = () => ({ children: [], appendChild(c) { this.children.push(c); }, setAttribute() {}, focus() { doc.activeElement = this; } });
  doc.body = el('body');
  let now = 0; const timers = [];
  const seeks = [];
  // Like the real player: relativeSeekBase reads video.currentTime, which holds the last seek's target.
  let position = 962;
  const ctx = { document: doc, el, window: {}, upNextUp: false, SpritzTrackMenu: require('../webos-receiver/track-menu'),
    media: { id: 'film', title: 'Show.S01E02.mp4', autoplay: true }, video: { currentTime: 962, paused: false, ended: false, readyState: 4 },
    pendingMetadataLoad: null, uiTimer: null, trackInventory: { audio: [{ id: 'a', selected: true }], subtitles: [] },
    filmDuration: () => 2532, filmTime: (t) => t, bufferedUntil: () => 1500, relativeSeekBase: () => position,
    togglePlayback() {}, requestPlayback() {}, seekTo(t) { seeks.push(t); position = t; },
    stop() {}, hidePairing() {}, idleNav: () => false, selectMediaTrack() {},
    Date: { now: () => now },
    setTimeout(fn, ms) { timers.push({ fn, at: now + ms }); return timers.length; }, clearTimeout(i) { if (timers[i - 1]) timers[i - 1].fn = null; } };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('var trackInventory ='), source.indexOf('\nfunction selectMediaTrack')), ctx);
  vm.runInContext(source.slice(source.indexOf('/* ---- overlay'), source.indexOf('/* appinfo disables')), ctx);
  const press = (code) => doc.listeners.keydown({ keyCode: code, target: doc.activeElement, preventDefault() {}, stopPropagation() {} });
  const advance = (ms) => { now += ms; for (const t of timers) if (t.fn && t.at <= now) { const f = t.fn; t.fn = null; f(); } };
  return { ctx, el, seeks, press, advance };
}

test('holding Right for 3 s is not one native seek per key-repeat: it lands as the first seek plus one', () => {
  const p = player();
  for (let i = 0; i < 40; i++) { p.press(KEY.RIGHT); p.advance(75); } // ~13 Hz, the LG's repeat rate
  p.advance(1000);
  assert.ok(p.seeks.length <= 2, `held key issued ${p.seeks.length} seeks: ${p.seeks.join(', ')}`);
  assert.equal(p.seeks[0], 992, 'the first press still seeks at once');
  assert.equal(p.seeks.at(-1), 962 + 40 * 30, 'the repeats add up to where the user let go');
  assert.equal(p.el('ghost-at').textContent.length > 0, true);
});

test('holding RW coalesces too, and the on-screen time follows every repeat', () => {
  const p = player();
  for (let i = 0; i < 10; i++) { p.press(KEY.RW); p.advance(60); }
  assert.equal(p.seeks.length, 1, 'only the first press seeks while the key is held');
  assert.equal(p.el('ghost-at').textContent, p.ctx.hhmmss(962 - 10 * 30), 'the tip shows where the hold has got to');
  p.advance(1000);
  assert.deepEqual(p.seeks, [932, 662]);
});

test('separate presses with a pause between them each seek straight away', () => {
  const p = player();
  p.press(KEY.RIGHT); p.advance(1000);
  p.press(KEY.RIGHT); p.advance(1000);
  p.press(KEY.LEFT); p.advance(1000);
  assert.deepEqual(p.seeks, [992, 1022, 992]);
});

test('a hold past the start stops at 0, so a press back the other way moves from 0', () => {
  const p = player();
  for (let i = 0; i < 40; i++) { p.press(KEY.LEFT); p.advance(60); }
  p.press(KEY.RIGHT); p.advance(1000);
  assert.equal(p.seeks.at(-1), 30);
});

test('a LOAD or STOP drops a held seek that has not landed yet', () => {
  const p = player();
  for (let i = 0; i < 5; i++) { p.press(KEY.RIGHT); p.advance(60); }
  p.ctx.cancelPendingSeek();
  p.advance(1000);
  assert.deepEqual(p.seeks, [992], 'a seek from the old film landed after it was replaced');
  const body = (name) => { const s = source.indexOf('\nfunction ' + name + '('); return source.slice(s, source.indexOf('\n}\n', s)); };
  assert.match(body('load'), /cancelPendingSeek\(\)/);
  assert.match(body('stop'), /cancelPendingSeek\(\)/);
});
