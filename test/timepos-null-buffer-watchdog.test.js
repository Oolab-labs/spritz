'use strict';
// mpv reports time-pos as null (property unavailable) when it stops: Stop, the stop main issues to hand a
// film to a TV, and the end of a file. The time-pos handler armed the 800 ms buffering watchdog on EVERY
// event, null included, so that last null armed a check on a player that was no longer playing. Nothing
// else ever clears that timer and no further time-pos arrives to prove progress, so 800 ms later it asked
// mpv where it was, got no position back, and drew the buffering spinner — e.g. over a TV that had already
// answered and had its connecting spinner hidden. Only a real position may arm the watchdog.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function harness() {
  const timers = new Map();
  let nextId = 1;
  const spin = new Set(['hidden']);
  const ctx = {
    paintNext() {}, refreshNext() {}, engine: 'mpv',
    st: { paused: false, ended: false, loaded: true, seeking: false, dragging: false, duration: 100, currentTime: 0 },
    spinner: { classList: { add: (c) => spin.add(c), remove: (c) => spin.delete(c), contains: (c) => spin.has(c) } },
    setTimeout: (fn, ms) => { const id = nextId++; timers.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => { timers.delete(id); },
    toast() {}, handBackTime() {}, saveProgress() {},
    // mpv after a stop: no file, so no position to report
    soda: { player: { stat: async () => ({ timePos: null, paused: false }) } },
    performance: { now: () => 0 }, seek: {}, paint() {}, curEl: {}, toPlayerTime: () => '', sponsorSegments: [], skipSponsors: false,
  };
  vm.createContext(ctx);
  vm.runInContext(
    slice('const showSpinner = ', 'function showIcon(which)') +
    slice('// ---- buffering watchdog', '// ---- the single event dispatcher') +
    slice('function dispatch(ev) {', '\nfunction onEnded(genuine) {') +
    '\nthis.dispatch = dispatch; this.hideSpinner = hideSpinner; this.showSpinner = showSpinner;', ctx);
  const bufTimers = () => [...timers.values()].filter((t) => t.ms === 800);
  return {
    ctx,
    spinning: () => !spin.has('hidden'),
    prop: (name, value) => ctx.dispatch({ type: 'property-change', name, value }),
    bufTimers,
    fireBufTimers: async () => { for (const t of bufTimers()) await t.fn(); },
  };
}

test('sanity: a real position still arms the buffering watchdog, and a real stall still shows the spinner', async () => {
  const h = harness();
  h.prop('time-pos', 12.5);
  assert.equal(h.bufTimers().length, 1, 'a real time-pos no longer arms the watchdog');
  h.ctx.soda.player.stat = async () => ({ timePos: 12.5, paused: false }); // genuinely stuck
  await h.fireBufTimers();
  assert.ok(h.spinning(), 'a real stall no longer shows the buffering spinner');
});

test('a null time-pos (mpv stopped) does not arm the watchdog or bring back a spinner after stop', async () => {
  const h = harness();
  h.prop('time-pos', 12.5);
  // main stops mpv (Stop, or handing the film to a TV): time-pos goes unavailable
  h.prop('time-pos', null);
  // the TV answered / the UI moved on and hid the spinner
  h.ctx.hideSpinner();
  // fire whatever stall check is pending (the last real frame's, which must see that an event landed since)
  await h.fireBufTimers();
  assert.ok(!h.spinning(), 'a stale buffering spinner appeared 800 ms after mpv stopped');
});
