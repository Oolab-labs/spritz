'use strict';
const withCastIcons = require('./helpers/cast-icon-stubs');
// Casting a still-downloading torrent MP4 to Chromecast waits in torrent.ensureIndexForCast before main
// even talks to the TV: the moov lookup (box-header reads of up to 30 s each) and then the index fetch
// itself (INDEX_TIMEOUT, 90 s). The renderer's handoff watchdog (45 s for Chromecast) is sized to main's
// worst case for the TV to answer, and it was counting that wait too, so a slow swarm got
// "<TV> isn't responding" while the TV was fine and the file index was still downloading. Main now says
// when it starts and stops waiting for the index, and the watchdog does not run during it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const source = read('src/renderer/renderer.js');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function harness() {
  let now = 0, nextId = 1;
  const timers = new Map();
  const toasts = [];
  let castEvent = null;
  const spinnerCls = new Set(['hidden']);
  const ctx = {
    spinner: { classList: { add: (c) => spinnerCls.add(c), remove: (c) => spinnerCls.delete(c) } },
    setTimeout: (fn, ms) => { const id = nextId++; timers.set(id, { fn, at: now + ms }); return id; },
    clearTimeout: (id) => { timers.delete(id); },
    toast: (m) => toasts.push(m),
    soda: { cast: { onEvent: (cb) => { castEvent = cb; } } },
  };
  vm.createContext(withCastIcons(ctx));
  vm.runInContext(
    slice('const showSpinner = ', '\n// Cast/DLNA handoff watchdog') +
    slice('const CAST_WATCHDOG_MS', '\nfunction showIcon(') +
    slice('soda.cast.onEvent((ev) => {', '\nsoda.dlna.onEvent') +
    '\nthis.api = { showSpinner, armCastWatchdog, hideSpinner, hideBufferSpinner, CAST_WATCHDOG_MS };', ctx);
  const advance = (ms) => {
    const until = now + ms;
    for (;;) { // fire in time order, with the clock at each timer's own moment, so re-armed timers count from then
      const due = [...timers].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]); now = due[1].at; due[1].fn();
    }
    now = until;
  };
  return { api: ctx.api, toasts, advance, emit: (ev) => castEvent(ev), spinnerHidden: () => spinnerCls.has('hidden') };
}

test('the Chromecast watchdog does not count main waiting for a torrent MP4 index', () => {
  const h = harness();
  h.api.showSpinner(); h.api.armCastWatchdog('Living Room TV');
  h.advance(5000);
  h.emit({ type: 'index-wait', waiting: true });
  h.advance(85000); // the index fetch runs most of its 90 s budget
  assert.deepEqual(h.toasts, [], 'no "isn\'t responding" while main is still fetching the index');
  assert.equal(h.spinnerHidden(), false, 'still waiting, so the spinner stays');
});

test('after the index wait the TV gets the full watchdog budget, and a silent TV is still reported', () => {
  const h = harness();
  h.api.showSpinner(); h.api.armCastWatchdog('Living Room TV');
  h.advance(30000);
  h.emit({ type: 'index-wait', waiting: true });
  h.advance(60000);
  h.emit({ type: 'index-wait', waiting: false });
  h.advance(h.api.CAST_WATCHDOG_MS - 1);
  assert.deepEqual(h.toasts, [], 'the TV gets its whole budget once main starts talking to it');
  h.advance(1);
  assert.equal(h.toasts.length, 1);
  assert.match(h.toasts[0], /^Living Room TV isn’t responding/);
});

test('mpv frames during the index wait do not drop the spinner', () => {
  const h = harness();
  h.api.showSpinner(); h.api.armCastWatchdog('TV');
  h.emit({ type: 'index-wait', waiting: true });
  h.api.hideBufferSpinner();
  assert.equal(h.spinnerHidden(), false);
});

test('an index wait with no cast pending arms nothing', () => {
  const h = harness();
  h.emit({ type: 'index-wait', waiting: true });
  h.emit({ type: 'index-wait', waiting: false });
  h.advance(600000);
  assert.deepEqual(h.toasts, []);
});

test('a cast given up during the index wait is not revived when the wait ends', () => {
  const h = harness();
  h.api.showSpinner(); h.api.armCastWatchdog('TV');
  h.emit({ type: 'index-wait', waiting: true });
  h.api.hideSpinner();
  h.emit({ type: 'index-wait', waiting: false });
  h.advance(600000);
  assert.deepEqual(h.toasts, []);
});

test('if main never reports the end of the wait, the watchdog still fires eventually', () => {
  const h = harness();
  h.api.showSpinner(); h.api.armCastWatchdog('TV');
  h.emit({ type: 'index-wait', waiting: true });
  h.advance(3600000);
  assert.equal(h.toasts.length, 1, 'a lost end event must not leave the spinner up forever');
});
