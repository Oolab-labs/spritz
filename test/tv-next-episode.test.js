'use strict';
const withCastIcons = require('./helpers/cast-icon-stubs');
// The next episode stays on the TV for AirPlay and DLNA too (#58 did it for Spritz Receiver and Google Cast).
// Before: a DLNA TV finishing a film looked like Stop pressed on the TV, so the Mac reloaded the old film at its
// end; an AirPlay film ending left Replay up with the TV parked on the last frame. Neither moved on.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const withTvRequest = require('./helpers/tv-request-ctx');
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
  const ctx = { engine: '', castHost: null, castAdvanceHost: null, dlnaAdvanceRef: null, airplayAdvance: false, tvAdvance: null, releaseTvUpNext() {}, currentKey: '/Show/Show.S01E02.mp4', resumeReady: false, st: { currentTime: 0 },
    castable: false, routesAvailable: true, console: { warn() {} }, castOverlay: { querySelector: () => ({}) }, btnAudio: { classList: { contains: () => false } }, btnSubs: { classList: { contains: () => false } },
    refreshAir() {}, populateAirTracks() {}, updateRemoteTime() {}, renderDiscoveryStatus() {}, renderCastMenu() {}, refreshCast() {}, enterChromecast() {}, enterCasting() {},
    hideSpinner() {}, showSpinner() {}, toast() {}, toastOver() {}, dlnaDevices: [],
    exitChromecast: () => calls.push('exit'), paintEndClock() {}, exitCasting: () => calls.push('exit'), onEnded: (g) => calls.push(g ? 'up next' : 'replay'), stop: () => calls.push('stop'),
    playNext: () => { calls.push('next'); return next; },
    soda: { power: { block() {}, unblock() {} }, history: { remove: (k) => calls.push('forget ' + k), get: () => null }, cast: { load: (h) => calls.push('cast ' + h) },
      dlna: { onEvent: (fn) => { on.dlna = fn; }, load: (r) => calls.push('dlna ' + r) },
      airplay: { onEvent: (fn) => { on.airplay = fn; }, rejoin: () => calls.push('rejoin') } } };
  vm.createContext(withTvRequest(withCastIcons(ctx)));
  vm.runInContext(slice('soda.airplay.onEvent((ev) => {', 'castStop.addEventListener') + slice('soda.dlna.onEvent((ev) => {', "window.addEventListener('resize', repositionPicker);")
    + '\nmpvAsked = currentKey;', ctx); // the main process has been asked for the film that is open
  const fire = (kind, ev, engine) => { if (engine) ctx.engine = engine; calls.length = 0; on[kind](ev); return calls.slice(); };
  return { ctx, calls, fire };
}

// Decided 2026-12-08: AirPlay and DLNA show the Up Next card (C02) on the Mac before moving on. The TV's part
// (remember the DLNA TV, leave and later rejoin the AirPlay route) runs only if the next item is taken.
test('DLNA: the end of the film offers Up Next; taking it keeps the TV', () => {
  const h = handlers(true);
  assert.deepEqual(h.fire('dlna', { type: 'ended', location: 'http://192.168.1.5:1234/desc.xml' }, 'dlna'), ['exit', 'up next']);
  assert.equal(h.ctx.dlnaAdvanceRef, null); // nothing is sent to the TV while the card counts down
  h.ctx.tvAdvance();
  assert.equal(h.ctx.dlnaAdvanceRef, 'http://192.168.1.5:1234/desc.xml');
});

// Its saved place is read first (2026-12-23), so it goes a moment after the stream is ready.
const read = () => new Promise((done) => setImmediate(done));
test('DLNA: once the next episode can be cast, it goes to the same TV, once', async () => {
  const h = handlers(true); h.ctx.dlnaAdvanceRef = 'http://192.168.1.5:1234/desc.xml';
  h.fire('airplay', { type: 'castable', castable: true }, 'mpv'); await read();
  assert.deepEqual(h.calls, ['dlna http://192.168.1.5:1234/desc.xml']);
  h.fire('airplay', { type: 'castable', castable: true }, 'mpv'); await read();
  assert.deepEqual(h.calls, []);
});

test('AirPlay: the end of the film offers Up Next on AirPlay; taking it leaves the route and asks to rejoin', async () => {
  const h = handlers(true);
  assert.deepEqual(h.fire('airplay', { type: 'ended' }, 'airplay'), ['up next']); // still on the TV during the card
  assert.equal(h.ctx.airplayAdvance, false);
  h.calls.length = 0; h.ctx.tvAdvance();
  assert.deepEqual(h.calls, ['exit']); assert.equal(h.ctx.airplayAdvance, true);
  h.fire('airplay', { type: 'castable', castable: true }, 'mpv'); await read();
  assert.deepEqual(h.calls, ['rejoin']);
  assert.equal(h.ctx.airplayAdvance, false);
  assert.deepEqual(handlers(true).fire('airplay', { type: 'ended' }, 'mpv'), []); // not ours
});

function route(opts) {
  const ctx = { engine: 'mpv', torrentActive: false, clearErrorStop() {}, clearTorrentNotice() {}, toastOver() {}, flushProgress() {}, applyRouteHints() {}, sourceIntent: 0, folderIntent: 0,
    st: {}, paintBuffered() {}, updateQuality() {}, isPlaylistFile: () => false, isTorrentSrc: () => false,
    playQueue: [], receiverAdvanceId: 'lg', castAdvanceHost: '192.168.1.5', dlnaAdvanceRef: 'loc', airplayAdvance: true, tvAdvance: () => {} };
  vm.createContext(withTvRequest(withCastIcons(ctx)));
  vm.runInContext(slice('function routeSource(', 'soda.player.onNotice(') + '\nthis.route = routeSource;', ctx);
  try { ctx.route('/Show/Show.S01E03.mp4', false, opts); } catch (e) { /* the rest of the load needs the whole app */ }
  return ctx;
}

test('the folder\'s next episode keeps the AirPlay and DLNA TV; a manual open cancels both', () => {
  const auto = route({ autoNext: true });
  assert.equal(auto.dlnaAdvanceRef, 'loc'); assert.equal(auto.airplayAdvance, true);
  const manual = route(undefined);
  assert.equal(manual.dlnaAdvanceRef, null); assert.equal(manual.airplayAdvance, false);
  assert.equal(manual.tvAdvance, null); // something else opened during the card: the TV's part must not run later
  for (const [from, to] of [['function stop() {', '// reset UI back to the welcome screen'], ['function enqueue(', '\n']]) {
    assert.match(slice(from, to), /dlnaAdvanceRef = null; airplayAdvance = false;/, from);
  }
  assert.match(slice('function stop() {', '// reset UI back to the welcome screen'), /tvAdvance = null/);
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

test('AirPlay: a folder with nothing after the last episode lets the TV go, and leaves nothing waiting to rejoin it', async () => {
  // Seen on the LG 2026-12-08 with #62 alone: after Show.S01E03 (the last in the folder) ended on AirPlay,
  // airplayAdvance stayed true. Here the TV is only rejoined if Up Next actually goes.
  const calls = [];
  let handler;
  const ctx = { engine: 'airplay', advancing: false, airplayAdvance: false, dlnaAdvanceRef: null, tvAdvance: null, releaseTvUpNext() {}, currentKey: '/Show/Show.S01E03.mp4', resumeReady: false, toastOver() {},
    castable: false, routesAvailable: true, castAdvanceHost: null, st: { fs: false }, console: { warn() {} },
    castOverlay: { querySelector: () => ({}) }, btnAudio: { classList: { contains: () => false } }, btnSubs: { classList: { contains: () => false } },
    controls: { classList: { remove() {} } }, document: { body: { style: {} } },
    refreshAir() {}, populateAirTracks() {}, updateRemoteTime() {}, enterCasting() {}, hideSpinner() {}, showSpinner() {}, toast() {},
    showIcon: (i) => calls.push('icon ' + i), exitCasting: () => calls.push('exit'),
    nextTarget: () => 'folder', askFolderNext: (found, none) => none(), offerUpNext: () => calls.push('card'),
    playNext: () => true, // the folder is still being asked: what playNext reported before #63
    soda: { power: { block() {}, unblock() {} }, history: { remove() {}, get: () => null }, fullscreen: { toggle() {} }, airplay: { onEvent: (fn) => { handler = fn; }, rejoin: () => calls.push('rejoin') }, cast: { load() {} } } };
  vm.createContext(withTvRequest(withCastIcons(ctx)));
  vm.runInContext(slice('function onEnded(genuine) {', 'function showEnded()') + slice('function showEnded()', '\n}\n') + '\n}\n'
    + 'var tvAdvance = null;\n' + slice('soda.airplay.onEvent((ev) => {', 'castStop.addEventListener') + '\nmpvAsked = currentKey;', ctx); // so the last check below can fail
  handler({ type: 'ended' });
  assert.equal(ctx.airplayAdvance, false);
  assert.equal(vm.runInContext('tvAdvance', ctx), null);
  assert.ok(calls.includes('icon replay'));
  assert.ok(!calls.includes('card'));
  handler({ type: 'castable', castable: true }); await read();
  assert.ok(!calls.includes('rejoin'));
});
