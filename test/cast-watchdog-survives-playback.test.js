'use strict';
const withCastIcons = require('./helpers/cast-icon-stubs');
// Picking a Chromecast/DLNA TV shows the spinner and arms a 45 s watchdog, so a TV that accepts the connection
// but never answers (an LG wedged in TRANSITIONING/701) ends in "isn't responding" instead of a silent hang.
// Cast from ACTIVE playback and it never fired: mpv plays on while main resolves the cast, every frame's
// time-pos ran armBufferWatchdog() → hideSpinner() → clearCastWatchdog(), so the timer died within one frame.
// Then main stops mpv for the handoff, and that stop (end-file reason 2, plus time-pos/paused-for-cache
// going unavailable) also ran hideSpinner(). mpv's own events say nothing about whether the TV answered, so
// they must not end the wait for it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const withTvRequest = require('./helpers/tv-request-ctx');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function harness() {
  const timers = new Map(), toasts = [], icons = [];
  let nextId = 1;
  const spin = new Set(['hidden']);
  const ctx = { releaseTvUpNext() {},
    engine: 'mpv', advancing: false, mpvLive: false, replacingLive: false, currentKey: null, tvAdvance: null,
    st: { paused: false, ended: false, loaded: true, seeking: false, dragging: false, duration: 100, currentTime: 0, fs: false },
    spinner: { classList: { add: (c) => spin.add(c), remove: (c) => spin.delete(c), contains: (c) => spin.has(c) } },
    setTimeout: (fn, ms) => { const id = nextId++; timers.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => { timers.delete(id); },
    toast: (t) => toasts.push(t), showIcon: (i) => icons.push(i),
    controls: { classList: { remove() {} } }, document: { body: { style: {} } },
    soda: { power: { block() {}, unblock() {} }, history: { remove() {} }, fullscreen: { toggle() {} }, player: { stat: async () => null } },
    nextTarget: () => null, closeUpNext() {}, handBackTime() {}, saveProgress() {},
    performance: { now: () => 0 }, seek: {}, paint() {}, curEl: {}, toPlayerTime: () => '', sponsorSegments: [], skipSponsors: false,
  };
  vm.createContext(withTvRequest(withCastIcons(ctx)));
  vm.runInContext(
    slice('const showSpinner = ', 'function showIcon(which)') +
    slice('// ---- buffering watchdog', '// ---- the single event dispatcher') +
    slice('function dispatch(ev) {', '\nfunction onEnded(genuine) {') +
    slice('function onEnded(genuine) {', '\n// ---- Up Next') +
    '\nthis.pick = (name) => { showSpinner(); armCastWatchdog(name); };' +
    'this.dispatch = dispatch; this.hideSpinner = hideSpinner;', ctx);
  const castTimers = () => [...timers.values()].filter((t) => t.ms === 45000);
  return {
    ctx, toasts, icons,
    spinning: () => !spin.has('hidden'),
    prop: (name, value) => ctx.dispatch({ type: 'property-change', name, value }),
    fireCastWatchdog: () => { const t = castTimers(); assert.equal(t.length, 1, 'cast watchdog should still be armed'); t[0].fn(); },
    castArmed: () => castTimers().length === 1,
  };
}

test('the click arms the cast watchdog (sanity: the sliced code is the real click path)', () => {
  assert.match(source, /showSpinner\(\); armCastWatchdog\(d\.name\);/);
  const h = harness();
  h.ctx.pick('LG TV');
  assert.ok(h.castArmed());
});

test('frame-rate time-pos while the cast resolves does not disarm the watchdog or hide the spinner', () => {
  const h = harness();
  h.ctx.pick('LG TV');
  for (let i = 1; i <= 30; i++) h.prop('time-pos', i / 24);
  assert.ok(h.castArmed(), 'time-pos from the still-playing local file cleared the cast watchdog');
  assert.ok(h.spinning(), 'the connecting spinner was hidden by local playback');
});

test('mpv stopping for the handoff does not disarm the watchdog, and a wedged TV gets the message', () => {
  const h = harness();
  h.ctx.pick('LG TV');
  h.prop('time-pos', 12.5);
  // main: doCastLoad / dlna go → mpvAddon.command('stop'), before the TV has answered
  h.prop('time-pos', null);
  h.prop('paused-for-cache', null);
  h.prop('seeking', null);
  h.ctx.dispatch({ type: 'end-file', reason: 2 });
  assert.ok(h.spinning(), 'the handoff stop hid the connecting spinner');
  assert.deepEqual(h.icons, [], 'the handoff stop put Replay up while the TV was still connecting');
  h.fireCastWatchdog();
  assert.equal(h.toasts.length, 1);
  assert.match(h.toasts[0], /LG TV isn’t responding/);
  assert.ok(!h.spinning());
});

test('a cast outcome still disarms it (hideSpinner keeps meaning "stopped waiting")', () => {
  const h = harness();
  h.ctx.pick('LG TV');
  h.ctx.hideSpinner(); // enterChromecast / cast error / resumed local file-loaded
  assert.ok(!h.castArmed());
  assert.ok(!h.spinning());
});

test('with no cast pending, local buffering and a stop behave as before', () => {
  const h = harness();
  h.prop('paused-for-cache', true);
  assert.ok(h.spinning());
  h.prop('paused-for-cache', false);
  assert.ok(!h.spinning());
  h.prop('seeking', true);
  assert.ok(h.spinning());
  h.prop('time-pos', 3);
  assert.ok(!h.spinning(), 'a fresh frame clears the buffering ring');
  h.ctx.dispatch({ type: 'end-file', reason: 2 });
  assert.deepEqual(h.icons, ['replay']);
});
