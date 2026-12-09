'use strict';
const withCastIcons = require('./helpers/cast-icon-stubs');
// Seen on the LG 2026-12-08: after a file finished on AirPlay the Mac showed Replay and 10:34 / 10:34, but the
// overlay still said "Playing on AirPlay" while the TV sat on the last frame. The end must say it finished; a new
// cast or a "preparing" update still sets its own text.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function harness(engine) {
  const text = { textContent: 'Playing on AirPlay' };
  let handler;
  const ctx = { engine, airPreparing: false, castable: false, routesAvailable: true, castAdvanceHost: null, console: { warn() {} },
    castOverlay: { querySelector: () => text }, btnAudio: { classList: { contains: () => false } }, btnSubs: { classList: { contains: () => false } },
    refreshAir() {}, populateAirTracks() {}, updateRemoteTime() {}, enterCasting() {}, exitCasting() {}, hideSpinner() {}, showSpinner() {}, toast() {},
    onEnded() {}, soda: { power: { block() {}, unblock() {} }, airplay: { onEvent: (fn) => { handler = fn; } }, cast: { load() {} } } };
  vm.createContext(withCastIcons(ctx));
  vm.runInContext(slice('soda.airplay.onEvent((ev) => {', 'castStop.addEventListener'), ctx);
  return { text, ctx, fire: (ev) => handler(ev) };
}

test('a file that finished on AirPlay says so', () => {
  const h = harness('airplay');
  h.fire({ type: 'ended' });
  assert.equal(h.text.textContent, 'Finished on AirPlay');
});

test('an end that is not ours leaves the label alone', () => {
  const h = harness('mpv');
  h.fire({ type: 'ended' });
  assert.equal(h.text.textContent, 'Playing on AirPlay');
});

test('the label is reset when a cast starts again', () => {
  assert.match(slice('function enterCasting() {', '\n}'), /'Playing on AirPlay'/);
});

test('playing again after the end on the TV says it is playing, and leaves the ended state', () => {
  // On the LG: Replay pressed twice after the end restarted the film on the TV from 0:00.
  const h = harness('airplay'); h.ctx.st = { ended: false };
  h.fire({ type: 'ended' }); h.ctx.st.ended = true;
  h.fire({ type: 'time', cur: 634.4, dur: 634.6 }); // the TV still at its last frame
  assert.equal(h.text.textContent, 'Finished on AirPlay'); assert.equal(h.ctx.st.ended, true);
  h.fire({ type: 'time', cur: 1.5, dur: 634.6 });
  assert.equal(h.text.textContent, 'Playing on AirPlay'); assert.equal(h.ctx.st.ended, false);
});
