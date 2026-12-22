'use strict';
// Google Cast is put back after a drop, but after three times without a quiet minute it gives up (cast-recovery.js). The
// window then went back to its own player and said where the film was paused, but main had stopped mpv when the cast began
// and did not open the film again: an empty player, whose Play button did nothing. Main also still took itself to be casting.
// And when the TV had not said yet where it was, the film came back at 0:00, or put back on the TV began there: main took
// the place from AirPlay's player, which waits unseen where the film was when it was opened.
// The whole window runs, with main.js's own Google Cast code behind it. The test is mpv, the TV and the stream server.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm'), { EventEmitter } = require('events');
const { macWindow } = require('./helpers/mac-window');
const source = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };
const own = (name) => require('../src/main/' + name);

const LONG = 3000, HERE = 60, THERE = 500; // where the film was here when it went to the TV, and where the TV has got to
const OPENED = 2; // where AirPlay's player was made ready

// film: what mpv holds. tv: the TV, which takes a film (true), refuses it (an Error) or says nothing (false). served: where
// each stream made for it after the first begins. airplay: what AirPlay was asked for.
async function mac({ answers = true } = {}) {
  const film = { file: null, paused: false, at: 0 }, airplay = [], served = [], handlers = {}, timers = [];
  // origin: the film's place at the start of the stream now served, which the TV counts from. busy: mpv is still at it.
  let m = null, origin = 0, busy = Promise.resolve(), hear = null;
  const tv = Object.assign(new EventEmitter(), { answers, stops: 0, capsFor: () => ({}), connectedHost: () => 'tv', stop() { tv.stops++; }, load(_host, _media, cb) { if (tv.answers) cb(tv.answers === true ? null : tv.answers); } });
  const says = (name, value) => m.emit('player.onEvent', { type: 'property-change', name, value });
  const mpv = async (name, url, _how, _index, opts) => {
    if (name === 'stop') { film.file = null; await m.emit('player.onEvent', { type: 'end-file', reason: 2 }); }
    if (name !== 'loadfile') return;
    Object.assign(film, { file: url, paused: /pause=yes/.test(opts), at: Number((/start=\+([\d.]+)/.exec(opts) || [0, 0])[1]) });
    await m.emit('player.onEvent', { type: 'file-loaded' }); await says('duration', LONG); await says('time-pos', film.at); await says('pause', film.paused);
  };
  const ctx = {
    console: { log() {}, error() {} }, process: { env: {} }, setTimeout: (f) => timers.push(f), clearTimeout() {}, Date, require: (n) => own(n.replace('./', '')),
    ipcMain: { on: (n, f) => { handlers[n] = f; }, handle() {} }, send: (channel, ev) => { if (channel === 'cast-event') m.emit('cast.onEvent', JSON.parse(JSON.stringify(ev))); },
    mpvAddon: { command: (...a) => { busy = busy.then(() => m.settle()).then(() => mpv(...a)); }, playerStat: () => ({ timePos: film.file ? film.at : 0, aid: '1', sid: 'no' }) }, mpvPos: () => film.file ? film.at : 0,
    mpvLastUrl: '/Film.mkv', lastCastTitle: 'Film', loadGen: 1, externalSubs: [], savedAid: null, savedSid: null, lastAvTime: 0, castUrl: 'http://mac/hls/film.m3u8', castSubs: [],
    apAddon: { prepare: () => airplay.push('prepare'), stopAirplay: () => airplay.push('stop'), setEventListener: (f) => { hear = f; } }, avItemFailed: false, pickerAttached: true, apStartWait: null,
    apTimeSeen: 0, apLastLoggedTime: 0, apExternalActive: false, apRejoin: own('airplay-rejoin').rejoinGate(), cancelDrop() {},
    receiverPlan: null, pendingReceiverOperation: null, // no Spritz TV has the film
    cast: tv, dlna: { stop() {} }, stopDlnaPoll() {}, outgoing: { release() {} }, recordErr() {}, castLog() {}, ctypeFor: () => 'video/mp4',
    lan: { castMime: () => 'video/mp4', castOrigin: () => origin, noteCastPosition() {}, noteAirplayPosition() {}, hasLiveCastStream: () => false, suspendAirplayPrep() {}, resumeAirplayPrep() {},
      serveMkv: (_input, o, cb) => { served.push(origin = o.startSec); cb('http://mac/mkv/b', [], [], 0, LONG, []); } },
    resolveChromecast: (input, caps, _track, startSec, cb) => { origin = startSec; cb('http://mac/mkv/a', { isMkv: true, input, caps, audioTracks: [], audioTrack: 0, dur: LONG }); },
    deviceMemory: { keyFor: () => null, profileFor: (_k, c) => c }, confirmObservation() {}, adoptReceiverSub() {}, playheadUpdate: () => null, torrent: { setPlayhead() {} },
    subGuard: { begin() {}, end() {}, supersede() {} }, seekHold: own('cast-seek-hold').createSeekHold(), castPositionLog: own('cast-position-log').createPositionLog(),
    ...own('resume-point'), castRecovery: own('cast-recovery'), castRecoveries: own('cast-recovery').fresh(), lastCastPos: 0, lastPlayerState: null, lastIdleReason: null, pendingObservation: null
  };
  vm.createContext(ctx);
  vm.runInContext(["  let castEngine = 'mpv';", slice('  const ENGINE_OK = {', '  // Stop mpv and give the prepared AVPlayer'), slice('  const isCasting = ', '  // slow LG answering late'), '  let castAttempt = 0, castMkv = null;',
    slice('  function beginCast() {', '  function setCastable('), slice("  cast.on('status', (s) => {", '  // Receiver finished the media'), slice('  function resumeLocalFromChromecast() {', '  // Resolve the AirPlay-castable URL'),
    slice('  function captureTracks() {', '  // Send whatever is currently open'), slice("  ipcMain.on('cast:load'", "  ipcMain.on('cast:play'"), slice("  ipcMain.on('cast:stop'", "  ipcMain.on('cast:selectTrack'"),
    slice('        apAddon.setEventListener((ev) => {', '        // Start route detection')].join('\n'), ctx);
  m = macWindow({ 'history.recents': () => [], 'credits.at': () => null, 'cast.load': (host) => handlers['cast:load'](null, { host }), 'cast.stop': () => handlers['cast:stop'](null),
    'player.play': () => { if (film.file) { film.paused = false; busy = busy.then(() => says('pause', false)); } } });
  await m.settle(); m.run("routeSource('/Film.mkv')"); await m.settle();
  await mpv('loadfile', '/Film.mkv', 'replace', '-1', 'pause=no,start=+' + OPENED); await says('seekable', true);
  const airplayAt = (cur) => hear({ type: 'time', cur, dur: LONG }), airplayTaken = () => hear({ type: 'external', active: true }), playedTo = async (at) => { film.at = at; await says('time-pos', at); };
  airplayAt(OPENED); await playedTo(HERE);
  await m.emit('cast.onEvent', { type: 'devices', devices: [{ name: 'TV', host: 'tv' }] });
  const pick = async () => { await m.click(m.el('menu-cast').querySelector('li.cast-dev')); await busy; };
  await pick();
  return Object.assign(m, { film, tv, airplay, served, airplayAt, airplayTaken, playedTo, pick, engine: () => vm.runInContext('castEngine', ctx),
    plays: async (at) => { tv.emit('status', { playerState: 'PLAYING', currentTime: at - origin }); await m.settle(); },
    // The TV hangs up on the stream (lanserver.js onCastStreamLost), and what main waits for before it acts has passed.
    drops: async () => { vm.runInContext("recoverCast('the receiver closed the connection')", ctx); while (timers.length) timers.shift()(); await m.settle(); await busy; }
  });
}
const up = (m, id) => !m.el(id).classList.contains('hidden');
const shown = (m) => ({ casting: up(m, 'casting-overlay') ? m.el('casting-overlay').querySelector('.cast-text').textContent : null, paused: m.run('st.paused'), at: m.run('st.currentTime'),
  icon: m.run("icPlay.classList.contains('hidden')") ? 'pause' : 'play', note: up(m, 'handback') ? m.el('handback-text').textContent : null });

test('given up after repeated drops: the film is open here again, paused where the TV had got to', async () => {
  const m = await mac(); await m.plays(THERE);
  for (let i = 1; i <= 3; i++) { await m.drops(); await m.plays(THERE + 10 * i); }
  assert.deepEqual([m.film.file, shown(m).casting, m.tv.stops], [null, 'Casting to TV', 0], 'three drops are put right on the TV');
  await m.drops();
  assert.deepEqual(m.film, { file: '/Film.mkv', paused: true, at: THERE + 30 });
  assert.deepEqual(shown(m), { casting: null, paused: true, at: THERE + 30, icon: 'play', note: 'The TV stopped. Paused here at 8:50.' });
  assert.deepEqual([m.engine(), m.tv.stops], ['mpv', 1], 'main is done with the TV too');
  assert.deepEqual(m.airplay, [], 'AirPlay was never touched by this cast and stays ready');
  await m.click(m.el('playpause')); await m.settle();
  assert.deepEqual([m.film.paused, shown(m).paused, shown(m).note], [false, false, null], 'Play plays it');
});

// ---- the TV never said where it was
const BACK = (at, clock) => [{ file: '/Film.mkv', paused: true, at }, { casting: null, paused: true, at, icon: 'play', note: 'The TV stopped. Paused here at ' + clock + '.' }];

test('the TV refuses the film: it is open here again, paused where it was', async () => {
  const m = await mac({ answers: new Error('LOAD_FAILED') });
  assert.deepEqual([m.film, shown(m)], BACK(HERE, '1:00'));
});

test('given up before the TV answered at all: the film is here again, paused where it was', async () => {
  const m = await mac({ answers: false });
  for (let i = 0; i < 4; i++) await m.drops();
  assert.deepEqual(m.served, [HERE, HERE, HERE], 'and each time it was put back on the TV, it was from there');
  assert.deepEqual([m.film, shown(m)], BACK(HERE, '1:00'));
});

test('AirPlay\'s player still runs for a few seconds after its menu was open: its clock is not the film\'s place', async () => {
  const m = await mac({ answers: false });
  m.airplayAt(OPENED + 3); m.airplayTaken(); m.airplayAt(OPENED + 4); // picked in macOS's own menu too, which is refused
  for (let i = 0; i < 4; i++) await m.drops();
  assert.deepEqual([m.film, shown(m), m.airplay], [...BACK(HERE, '1:00'), ['stop']]);
});

test('cast again further on, and dropped before the TV said where it was: put back from there, not from where the first cast got to', async () => {
  const m = await mac(); await m.plays(THERE); await m.click(m.el('cast-stop')); await m.settle();
  await m.playedTo(THERE + 300); m.tv.answers = false; await m.pick(); await m.drops();
  assert.deepEqual(m.served, [THERE + 300]);
});
