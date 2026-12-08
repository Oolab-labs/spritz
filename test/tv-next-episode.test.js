'use strict';
// The next episode stays on the TV for AirPlay and DLNA too (#58 did it for Spritz Receiver and Google Cast).
// Before: a DLNA TV finishing a film looked like Stop pressed on the TV, so the Mac reloaded the old film at its
// end; an AirPlay film ending left Replay up with the TV parked on the last frame. Neither moved on.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };
const { finishedOnTv } = require('../src/main/dlna-end');

test('DLNA: the TV stopping in the last seconds is the end of the film; earlier it is a Stop', () => {
  assert.equal(finishedOnTv(1320.5, 1324), true);
  assert.equal(finishedOnTv(1314.5, 1324), true);  // the TV reports once a second and may stop a little short
  assert.equal(finishedOnTv(600, 1324), false);    // Stop pressed mid-film still hands back
  assert.equal(finishedOnTv(0, 1324), false);
  assert.equal(finishedOnTv(5, 0), false);         // no duration known: never guess an end
});

function handlers(next) {
  const calls = [];
  const on = {};
  const ctx = { engine: '', castHost: null, castAdvanceHost: null, dlnaAdvanceRef: null, airplayAdvance: false, currentKey: '/Show/Show.S01E02.mp4',
    castable: false, routesAvailable: true, console: { warn() {} }, castOverlay: { querySelector: () => ({}) }, btnAudio: { classList: { contains: () => false } }, btnSubs: { classList: { contains: () => false } },
    refreshAir() {}, populateAirTracks() {}, updateRemoteTime() {}, renderDiscoveryStatus() {}, renderCastMenu() {}, refreshCast() {}, enterChromecast() {}, enterCasting() {},
    hideSpinner() {}, showSpinner() {}, toast() {}, dlnaDevices: [],
    exitChromecast: () => calls.push('exit'), exitCasting: () => calls.push('exit'), onEnded: () => calls.push('replay'), stop: () => calls.push('stop'),
    playNext: () => { calls.push('next'); return next; },
    soda: { history: { remove: (k) => calls.push('forget ' + k) }, cast: { load: (h) => calls.push('cast ' + h) },
      dlna: { onEvent: (fn) => { on.dlna = fn; }, load: (r) => calls.push('dlna ' + r) },
      airplay: { onEvent: (fn) => { on.airplay = fn; }, rejoin: () => calls.push('rejoin') } } };
  vm.createContext(ctx);
  vm.runInContext(slice('soda.airplay.onEvent((ev) => {', 'castStop.addEventListener') + slice('soda.dlna.onEvent((ev) => {', "window.addEventListener('resize', repositionPicker);"), ctx);
  const fire = (kind, ev, engine) => { if (engine) ctx.engine = engine; calls.length = 0; on[kind](ev); return calls.slice(); };
  return { ctx, calls, fire };
}

test('DLNA: the end of the film moves on and remembers the TV; nothing next goes home', () => {
  const h = handlers(true);
  assert.deepEqual(h.fire('dlna', { type: 'ended', location: 'http://192.168.1.5:1234/desc.xml' }, 'dlna'), ['forget /Show/Show.S01E02.mp4', 'exit', 'next']);
  assert.equal(h.ctx.dlnaAdvanceRef, 'http://192.168.1.5:1234/desc.xml');
  const none = handlers(false);
  assert.deepEqual(none.fire('dlna', { type: 'ended', location: 'x' }, 'dlna'), ['forget /Show/Show.S01E02.mp4', 'exit', 'next', 'stop']);
  assert.equal(none.ctx.dlnaAdvanceRef, null);
});

test('DLNA: once the next episode can be cast, it goes to the same TV, once', () => {
  const h = handlers(true); h.ctx.dlnaAdvanceRef = 'http://192.168.1.5:1234/desc.xml';
  assert.deepEqual(h.fire('airplay', { type: 'castable', castable: true }, 'mpv'), ['dlna http://192.168.1.5:1234/desc.xml']);
  assert.deepEqual(h.fire('airplay', { type: 'castable', castable: true }, 'mpv'), []);
});

test('AirPlay: the end of the film moves on and asks to rejoin the route; nothing next keeps Replay', () => {
  const h = handlers(true);
  assert.deepEqual(h.fire('airplay', { type: 'ended' }, 'airplay'), ['forget /Show/Show.S01E02.mp4', 'next', 'exit']);
  assert.equal(h.ctx.airplayAdvance, true);
  assert.deepEqual(h.fire('airplay', { type: 'castable', castable: true }, 'mpv'), ['rejoin']);
  assert.equal(h.ctx.airplayAdvance, false);
  const none = handlers(false);
  assert.deepEqual(none.fire('airplay', { type: 'ended' }, 'airplay'), ['forget /Show/Show.S01E02.mp4', 'next', 'replay']);
  assert.equal(none.ctx.airplayAdvance, false);
  assert.deepEqual(handlers(true).fire('airplay', { type: 'ended' }, 'mpv'), []); // not ours
});

function route(opts) {
  const ctx = { engine: 'mpv', clearErrorStop() {}, clearTorrentNotice() {}, applyRouteHints() {}, sourceIntent: 0, folderIntent: 0,
    st: {}, paintBuffered() {}, updateQuality() {}, isPlaylistFile: () => false, isTorrentSrc: () => false,
    playQueue: [], receiverAdvanceId: 'lg', castAdvanceHost: '192.168.1.5', dlnaAdvanceRef: 'loc', airplayAdvance: true };
  vm.createContext(ctx);
  vm.runInContext(slice('function routeSource(', 'soda.player.onNotice(') + '\nthis.route = routeSource;', ctx);
  try { ctx.route('/Show/Show.S01E03.mp4', false, opts); } catch (e) { /* the rest of the load needs the whole app */ }
  return ctx;
}

test('the folder\'s next episode keeps the AirPlay and DLNA TV; a manual open cancels both', () => {
  const auto = route({ autoNext: true });
  assert.equal(auto.dlnaAdvanceRef, 'loc'); assert.equal(auto.airplayAdvance, true);
  const manual = route(undefined);
  assert.equal(manual.dlnaAdvanceRef, null); assert.equal(manual.airplayAdvance, false);
  for (const [from, to] of [['function stop() {', '// reset UI back to the welcome screen'], ['function enqueue(', '\n']]) {
    assert.match(slice(from, to), /dlnaAdvanceRef = null; airplayAdvance = false;/, from);
  }
});

test('AirPlay: the route is rejoined only once the next item has loaded here', () => {
  const { rejoinGate } = require('../src/main/airplay-rejoin');
  const g = rejoinGate();
  g.prepared(); assert.equal(g.request('http://mac/E03'), false);   // asked before the item is ready: wait
  assert.equal(g.ready('http://mac/E03'), true);                     // ready → rejoin now, once
  assert.equal(g.ready('http://mac/E03'), false);
  const early = rejoinGate(); early.prepared(); early.ready('http://mac/E03');
  assert.equal(early.request('http://mac/E03'), true);              // ready before the request arrived
  const stale = rejoinGate(); stale.prepared(); stale.request('http://mac/E03');
  assert.equal(stale.ready('http://mac/E04'), false);               // another item becoming ready does not count
  const failed = rejoinGate(); failed.prepared(); failed.request('http://mac/E03'); failed.cancel();
  assert.equal(failed.ready('http://mac/E03'), false);              // a failed item is not rejoined
});
