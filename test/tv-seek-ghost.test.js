'use strict';
// Seek ghost (assessment-2026-12/tv-anim-ideas/mockups.html, 5). PR #157 made a held Left/Right/FF/RW
// coalesce into one seek: the first press seeks at once and the repeats keep a pending target. This draws
// that pending target: a hollow knob, a dashed reach line from the real knob and the target time. When the
// coalesced seek is issued the ghost goes and the real knob and blue bar glide there, once.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const KEY = { LEFT: 37, RIGHT: 39, FF: 417, RW: 412 };
const D = 2532;

function player({ reduced = false } = {}) {
  const doc = { activeElement: null, listeners: {} };
  const els = {};
  const el = (id) => {
    if (els[id]) return els[id];
    const e = els[id] = { id, textContent: '', hidden: false, style: {}, children: [], innerHTML: '', classWrites: [],
      focus() { doc.activeElement = this; }, blur() { if (doc.activeElement === this) doc.activeElement = null; },
      click() { if (this.onclick) this.onclick(); }, appendChild(c) { this.children.push(c); }, setAttribute() {} };
    let cls = '';
    Object.defineProperty(e, 'className', { get: () => cls, set: (v) => { cls = v; e.classWrites.push(v); } });
    return e;
  };
  doc.addEventListener = (t, fn) => { doc.listeners[t] = fn; };
  doc.createElement = () => ({ children: [], appendChild(c) { this.children.push(c); }, setAttribute() {}, focus() { doc.activeElement = this; } });
  doc.body = el('body');
  let now = 0; const timers = [];
  const seeks = [];
  let position = 962;
  const video = { paused: false, ended: false, readyState: 4 };
  Object.defineProperty(video, 'currentTime', { get: () => position, set: (v) => { position = v; } });
  const ctx = { document: doc, el, upNextUp: false, SpritzTrackMenu: require('../webos-receiver/track-menu'),
    window: { matchMedia: (q) => ({ matches: reduced && /prefers-reduced-motion:\s*reduce/.test(q) }) },
    media: { id: 'film', title: 'Show.S01E02.mp4', autoplay: true }, video,
    pendingMetadataLoad: null, uiTimer: null, trackInventory: { audio: [{ id: 'a', selected: true }], subtitles: [] },
    filmDuration: () => D, filmTime: (t) => t, bufferedUntil: () => 1500, relativeSeekBase: () => position,
    togglePlayback() {}, requestPlayback() {}, seekTo(t) { seeks.push(t); position = t; ctx.showUi(); },
    stop() {}, hidePairing() {}, idleNav: () => false, selectMediaTrack() {},
    Date: { now: () => now },
    setTimeout(fn, ms) { timers.push({ fn, at: now + ms }); return timers.length; }, clearTimeout(i) { if (timers[i - 1]) timers[i - 1].fn = null; } };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('var trackInventory ='), source.indexOf('\nfunction selectMediaTrack')), ctx);
  vm.runInContext(source.slice(source.indexOf('/* ---- overlay'), source.indexOf('/* appinfo disables')), ctx);
  const press = (code) => doc.listeners.keydown({ keyCode: code, target: doc.activeElement, preventDefault() {}, stopPropagation() {} });
  const advance = (ms) => { now += ms; for (const t of timers) if (t.fn && t.at <= now) { const f = t.fn; t.fn = null; f(); } };
  const cls = () => el('track').className.split(/\s+/);
  const x = (id) => { const m = /translateX\((-?[\d.]+)%\)/.exec(el(id).style.transform || ''); return m ? Number(m[1]) : NaN; };
  const onsets = (name) => el('track').classWrites.filter((v, i, a) => v.split(' ').includes(name) && !(a[i - 1] || '').split(' ').includes(name)).length;
  return { ctx, el, seeks, press, advance, cls, x, onsets, at: () => position };
}
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} vs ${b}`);

test('holding Right: the ghost knob and tip follow the pending target, ahead of the real knob', () => {
  const p = player();
  p.press(KEY.RIGHT);
  assert.ok(!p.cls().includes('ghosting'), 'a single press seeks at once: nothing pending, no ghost');
  for (let i = 0; i < 5; i++) { p.advance(80); p.press(KEY.RIGHT); }
  assert.ok(p.cls().includes('ghosting'), 'the ghost shows while a held seek is pending');
  const target = 962 + 6 * 30;
  near(p.x('ghost'), 100 * target / D, 'the ghost sits on the pending target');
  near(p.x('knob-rail'), 100 * 992 / D, 'the real knob stays where the film is');
  assert.equal(p.el('ghost-at').textContent, p.ctx.hhmmss(target));
  assert.equal(p.el('ghost-by').textContent, '+2:30', 'the tip says how far ahead of the film the target is');
  near(p.x('reach'), 100 * 992 / D, 'the reach line starts at the real knob');
  near(p.x('reach') + p.x('reach-dash') + 100, 100 * target / D, 'and ends at the ghost');
  p.press(KEY.RIGHT);
  near(p.x('ghost'), 100 * (target + 30) / D, 'each repeat moves the ghost on');
});

test('holding Left: the ghost runs behind the knob and the tip counts back', () => {
  const p = player();
  for (let i = 0; i < 4; i++) { p.press(KEY.LEFT); p.advance(80); }
  const target = 962 - 4 * 30;
  near(p.x('ghost'), 100 * target / D, 'the ghost sits on the pending target');
  assert.equal(p.el('ghost-by').textContent, '−1:30');
  near(p.x('reach'), 100 * target / D, 'backwards, the reach line starts at the ghost');
  near(p.x('reach') + p.x('reach-dash') + 100, 100 * 932 / D, 'and ends at the real knob');
});

test('when the coalesced seek is issued the ghost hides and the real knob glides there, once', () => {
  const p = player();
  for (let i = 0; i < 10; i++) { p.press(KEY.RIGHT); p.advance(80); }
  assert.equal(p.onsets('ghosting'), 1, 'the ghost comes on once per hold, not once per repeat');
  assert.equal(p.onsets('glide'), 0, 'nothing glides while the key is held');
  p.advance(300);
  assert.deepEqual(p.seeks, [992, 962 + 10 * 30]);
  assert.ok(!p.cls().includes('ghosting'), 'the ghost hides when the seek is issued');
  assert.ok(p.cls().includes('glide'), 'the real knob glides to the target');
  near(p.x('knob-rail'), 100 * (962 + 300) / D, 'the knob is painted at the target');
  p.advance(1000);
  assert.ok(!p.cls().includes('glide'), 'the glide is taken off after it has played');
  assert.equal(p.onsets('glide'), 1, 'the glide plays once per landing');
});

test('a single press neither ghosts nor glides; a LOAD or STOP drops the ghost', () => {
  const p = player();
  p.press(KEY.RIGHT); p.advance(1000);
  assert.equal(p.onsets('ghosting') + p.onsets('glide'), 0);
  for (let i = 0; i < 4; i++) { p.press(KEY.RIGHT); p.advance(60); }
  assert.ok(p.cls().includes('ghosting'));
  p.ctx.cancelPendingSeek();
  assert.ok(!p.cls().includes('ghosting'), 'a dropped seek leaves no ghost behind');
  p.advance(1000);
  assert.equal(p.onsets('glide'), 0);
});

test('reduced motion: no glide, the knob is simply at the target when the seek lands', () => {
  const p = player({ reduced: true });
  for (let i = 0; i < 6; i++) { p.press(KEY.RIGHT); p.advance(80); }
  p.advance(300);
  assert.equal(p.onsets('glide'), 0);
  assert.ok(!p.cls().includes('ghosting'));
  near(p.x('knob-rail'), 100 * (962 + 180) / D, 'end state at once');
});

const css = source.slice(source.indexOf('<style>') + 7, source.indexOf('</style>')).replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));

test('the ghost animates transform and opacity only, with the mockup timing', () => {
  const moving = rules.filter((r) => /transition\s*:/.test(r.body) && /ghost|reach|glide|knob-rail/.test(r.sel));
  assert.ok(moving.length >= 2, 'the ghost and the glide have transitions');
  for (const r of moving) {
    for (const part of r.body.match(/transition\s*:\s*([^;]+)/)[1].split(/,(?![^(]*\))/)) {
      assert.match(part.trim(), /^(transform|opacity|none)\b/, `${r.sel} animates only transform/opacity: ${part}`);
    }
    assert.doesNotMatch(r.body, /infinite|animation\s*:/, `${r.sel} never loops`);
  }
  const all = moving.map((r) => r.body).join(';');
  assert.match(all, /transform \.12s linear/, 'ghost follows each repeat at .12s linear');
  assert.match(all, /opacity \.2s/, 'ghost fades in .2s');
  assert.match(all, /transform \.35s cubic-bezier\(\.2,\s*\.8,\s*\.2,\s*1\)/, 'the knob glides .35s on the mockup ease');
});

test('reduced motion: the CSS turns every ghost and glide transition off', () => {
  const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce) { .track'));
  assert.ok(block.length < css.length, 'a reduced-motion block for the track');
  const body = block.slice(0, block.indexOf('} }') + 1);
  for (const s of ['.ghost-rail', '.reach', '.knob-rail', '.lane .play']) assert.ok(body.includes(s), s);
  assert.match(body, /transition:\s*none/);
});
