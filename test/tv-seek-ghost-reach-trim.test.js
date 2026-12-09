'use strict';
// rc.19 hardware pass, LG: while a held seek was pending, the dashed reach line ran ~45-80 px past the
// ghost knob. paintSeekGhost's clip math is right for the values it writes (tv-seek-ghost.test.js), but
// the ghost rail eases to each new target (transform .12s linear) while the reach box and its dash strip
// jumped there. A held key retargets every 50-100 ms, so the ghost never catches up and the reach end
// stayed 1.5-2.5 repeats ahead of it. The page's script tests run without its CSS, so this one plays the
// stylesheet's transform transitions over the transforms the script writes and measures the result.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const KEY = { LEFT: 37, RIGHT: 39 };
const D = 2532, TRACK_PX = 1700;

const css = source.slice(source.indexOf('<style>') + 7, source.indexOf('</style>')).replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({ sels: m[1].split(',').map((s) => s.trim()), body: m[2] }));
// The transform transition that applies to an element while ghosting (no glide, motion allowed).
function transformTransition(selector) {
  let found = { ms: 0, timing: null };
  for (const r of rules) {
    if (!r.sels.includes(selector)) continue;
    const m = /transition\s*:\s*([^;]+)/.exec(r.body);
    if (!m) continue;
    found = { ms: 0, timing: null };
    for (const part of m[1].split(/,(?![^(]*\))/)) {
      const t = /^\s*transform\s+([\d.]+)(m?s)\s*(.*)$/.exec(part);
      if (t) found = { ms: Number(t[1]) * (t[2] === 's' ? 1000 : 1), timing: t[3].trim() || 'ease' };
    }
  }
  return found;
}

function player() {
  const doc = { activeElement: null, listeners: {} };
  const els = {};
  let now = 0; const timers = [];
  const el = (id) => {
    if (els[id]) return els[id];
    const writes = [];
    const style = {};
    let tf = '';
    Object.defineProperty(style, 'transform', { get: () => tf, set: (v) => { tf = v; writes.push({ at: now, v, jump: style.transitionProperty === 'opacity' }); } });
    const e = els[id] = { id, textContent: '', hidden: false, style, writes, offsetWidth: TRACK_PX, children: [], innerHTML: '', className: '',
      focus() { doc.activeElement = this; }, blur() { if (doc.activeElement === this) doc.activeElement = null; },
      click() { if (this.onclick) this.onclick(); }, appendChild(c) { this.children.push(c); }, setAttribute() {} };
    return e;
  };
  doc.addEventListener = (t, fn) => { doc.listeners[t] = fn; };
  doc.createElement = () => ({ children: [], appendChild(c) { this.children.push(c); }, setAttribute() {}, focus() { doc.activeElement = this; } });
  doc.body = el('body');
  let position = 962;
  const video = { paused: false, ended: false, readyState: 4 };
  Object.defineProperty(video, 'currentTime', { get: () => position, set: (v) => { position = v; } });
  const ctx = { document: doc, el, upNextUp: false, SpritzTrackMenu: require('../webos-receiver/track-menu'),
    window: { matchMedia: () => ({ matches: false }) },
    media: { id: 'film', title: 'Show.S01E02.mp4', autoplay: true }, video,
    pendingMetadataLoad: null, uiTimer: null, trackInventory: { audio: [{ id: 'a', selected: true }], subtitles: [] },
    filmDuration: () => D, filmTime: (t) => t, bufferedUntil: () => 1500, relativeSeekBase: () => position,
    togglePlayback() {}, requestPlayback() {}, seekTo(t) { position = t; ctx.showUi(); },
    stop() {}, hidePairing() {}, idleNav: () => false, selectMediaTrack() {},
    Date: { now: () => now },
    setTimeout(fn, ms) { timers.push({ fn, at: now + ms }); return timers.length; }, clearTimeout(i) { if (timers[i - 1]) timers[i - 1].fn = null; } };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('var trackInventory ='), source.indexOf('\nfunction selectMediaTrack')), ctx);
  vm.runInContext(source.slice(source.indexOf('/* ---- overlay'), source.indexOf('/* appinfo disables')), ctx);
  const press = (code) => doc.listeners.keydown({ keyCode: code, target: doc.activeElement, preventDefault() {}, stopPropagation() {} });
  const advance = (ms) => { now += ms; for (const t of timers) if (t.fn && t.at <= now) { const f = t.fn; t.fn = null; f(); } };
  // What the TV draws at time `at`: each written translateX(%) played through the element's transform
  // transition (linear; a new end value restarts it from where it is drawn, the same end value does not;
  // a write made while transitionProperty leaves transform out lands at once).
  const drawn = (id, at, tr) => {
    let from = 0, to = 0, start = -Infinity;
    const pos = (t) => (tr.ms > 0 ? from + (to - from) * Math.min(1, (t - start) / tr.ms) : to);
    for (const w of el(id).writes) {
      if (w.at > at) break;
      const v = Number(/translateX\((-?[\d.]+)%\)/.exec(w.v)[1]);
      if (w.jump) { from = to = v; start = w.at; continue; }
      if (v === to) continue;
      from = pos(w.at); to = v; start = w.at;
    }
    return pos(at);
  };
  return { press, advance, drawn, now: () => now, ghosting: () => / ghosting/.test(el('track').className) };
}

const ghostTr = transformTransition('.ghost-rail');
const tr = { ghost: ghostTr, reach: transformTransition('.reach'), dash: transformTransition('#reach-dash'), knob: transformTransition('.knob-rail') };

// Hold the key twice (the second hold starts where the first left the ghost); from the moment the ghost
// is up to the release, sample every 5 ms the drawn
// ghost centre, knob centre and the two ends of the visible dash (all in px along the track).
function hold(code, repeatMs) {
  const p = player();
  const samples = [];
  for (let i = 0; i < 28; i++) {
    if (i === 14) p.advance(2000);
    p.press(code);
    for (let s = 0; s < repeatMs; s += 5) {
      p.advance(5);
      if (!p.ghosting()) continue;
      const px = (id, t) => TRACK_PX * p.drawn(id, p.now(), t) / 100;
      const box = px('reach', tr.reach);
      samples.push({ t: p.now(), ghost: px('ghost', tr.ghost), knob: px('knob-rail', tr.knob), lo: box, hi: box + px('reach-dash', tr.dash) + TRACK_PX });
    }
  }
  assert.ok(samples.length > 50, 'the hold kept the ghost up long enough to measure');
  return samples;
}
const worst = (samples, f) => samples.reduce((m, s) => Math.max(m, Math.abs(f(s))), 0);

for (const repeatMs of [50, 80]) {
  test(`holding Right (repeat every ${repeatMs} ms): the reach line runs from the knob to the ghost centre`, () => {
    const s = hold(KEY.RIGHT, repeatMs);
    assert.ok(s[s.length - 1].ghost > s[s.length - 1].knob + 100, 'the ghost is well ahead of the knob');
    assert.ok(worst(s, (x) => x.hi - x.ghost) < 0.5, `the far end sits on the ghost centre; worst miss ${worst(s, (x) => x.hi - x.ghost).toFixed(1)} px`);
    assert.ok(worst(s, (x) => x.lo - x.knob) < 0.5, `the near end sits on the knob; worst miss ${worst(s, (x) => x.lo - x.knob).toFixed(1)} px`);
  });
  test(`holding Left (repeat every ${repeatMs} ms): the reach line runs from the ghost centre to the knob`, () => {
    const s = hold(KEY.LEFT, repeatMs);
    assert.ok(s[s.length - 1].ghost < s[s.length - 1].knob - 100, 'the ghost is well behind the knob');
    assert.ok(worst(s, (x) => x.lo - x.ghost) < 0.5, `the far end sits on the ghost centre; worst miss ${worst(s, (x) => x.lo - x.ghost).toFixed(1)} px`);
    assert.ok(worst(s, (x) => x.hi - x.knob) < 0.5, `the near end sits on the knob; worst miss ${worst(s, (x) => x.hi - x.knob).toFixed(1)} px`);
  });
}

test('the reach line moves on the ghost\'s own timing, and reduced motion stops it too', () => {
  assert.ok(ghostTr.ms > 0, 'the ghost eases to each target');
  for (const k of ['reach', 'dash']) {
    assert.deepEqual(tr[k], ghostTr, `${k}: same duration and timing as the ghost, so the two ends stay together`);
  }
  const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce) { .track'));
  const body = block.slice(0, block.indexOf('} }') + 1);
  assert.ok(body.includes('#reach-dash'), 'the dash strip is in the reduced-motion block');
});
