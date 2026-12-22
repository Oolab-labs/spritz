'use strict';
// Handing a film to the Spritz Receiver pauses mpv, but in receiver mode dispatch() drops every mpv event
// (the TV owns the clock), so the pause never reaches st.paused. The buffering watchdog armed by the last
// local frame then fired 800 ms later, saw "playing, no progress" and drew the buffering spinner over the
// "Playing on TV" overlay. Nothing hides it in receiver mode, so it stayed for the whole cast while the TV
// played (seen on the LG 2026-12-17: spinner at +1.5 s, never cleared). In receiver mode the local player
// is not the one playing, so the local watchdog has nothing to say.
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


test('a buffering check armed before a receiver cast does not draw the spinner during it', async () => {
  const h = harness();
  h.prop('time-pos', 12.5);                 // last local frame before the hand-off arms the 800 ms check
  assert.equal(h.bufTimers().length, 1);
  h.ctx.engine = 'receiver';                // enterReceiver(): setPlaybackEngine('receiver') ...
  h.ctx.hideSpinner();                      // ... then hides the connecting spinner
  h.prop('pause', true);                    // mpv's pause arrives, and receiver-mode dispatch drops it
  await h.fireBufTimers();
  assert.equal(h.spinning(), false, 'the local watchdog drew a buffering spinner over a receiver cast');
});

test('sanity: the same stall still shows the spinner when the Mac is the one playing', async () => {
  const h = harness();
  h.prop('time-pos', 12.5);
  h.ctx.soda.player.stat = async () => ({ timePos: 12.5, paused: false });
  await h.fireBufTimers();
  assert.equal(h.spinning(), true);
});
