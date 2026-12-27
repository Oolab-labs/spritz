'use strict';
const withCastIcons = require('./helpers/cast-icon-stubs');
// The display-sleep lock (powerSaveBlocker 'prevent-display-sleep', taken by soda.power.block) was held on the
// end screen: showEnded() never released it, only stop() did, so a Mac left on Replay after a film never slept its
// display. It must let go when a film ends with nothing following, and be taken again on every way playback
// resumes from there: Replay here, Replay on the TV (from the Mac, or the TV playing it again by itself), a new
// cast, and another file (open, torrent, stream site, another episode of the torrent).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const withTvRequest = require('./helpers/tv-request-ctx');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function powerLog() {
  const log = [];
  return { log, power: { block: () => log.push('block'), unblock: () => log.push('unblock') } };
}

test('a film that ends with nothing next lets the display sleep', () => {
  const p = powerLog();
  const ctx = { advancing: false, tvAdvance: null, releaseTvUpNext() {}, st: { ended: false, fs: false },
    showIcon() {}, hideSpinner() {}, controls: { classList: { remove() {} } }, document: { body: { style: {} } },
    soda: { power: p.power, fullscreen: { toggle() {} } } };
  ctx.handOffTo = () => undefined; // no TV waiting
  vm.createContext(withTvRequest(withCastIcons(ctx)));
  vm.runInContext(slice('function showEnded() {', '\n// ---- Up Next'), ctx);
  vm.runInContext('showEnded()', ctx);
  assert.deepEqual(p.log, ['unblock']);
});

function icon(hidden) { const cls = new Set(hidden ? ['hidden'] : []); return { classList: { contains: (c) => cls.has(c) } }; }
function playButton(engine, shown) {
  const p = powerLog();
  let click;
  const remote = { play() {}, pause() {}, seek() {} };
  const ctx = { engine, st: { ended: shown === 'replay', loaded: true, paused: shown === 'play' },
    icPlay: icon(shown !== 'play'), icReplay: icon(shown !== 'replay'), showIcon() {}, receiverControl() {}, remoteSeek() {},
    playpause: { addEventListener: (_t, fn) => { click = fn; } },
    soda: { power: p.power, airplay: remote, cast: remote, dlna: remote, player: remote } };
  ctx.handOffTo = () => undefined; // no TV waiting
  vm.createContext(withTvRequest(withCastIcons(ctx)));
  vm.runInContext('let mpvLive = true;' + slice('let reopen = null;', 'function open(src, opts)') + slice("playpause.addEventListener('click', () => {", 'stopBtn.addEventListener'), ctx);
  return { log: p.log, press: () => click() };
}

for (const engine of ['mpv', 'airplay']) {
  test(`Replay (${engine}) takes the display-sleep lock again`, () => {
    const b = playButton(engine, 'replay');
    b.press();
    assert.deepEqual(b.log, ['block']);
  });
  test(`play and pause (${engine}) leave the lock alone`, () => {
    for (const shown of ['play', 'pause']) { const b = playButton(engine, shown); b.press(); assert.deepEqual(b.log, []); }
  });
}

test('the TV playing a finished film again (AirPlay) takes the lock again', () => {
  const p = powerLog();
  const text = { textContent: '' };
  const ctx = { engine: 'airplay', st: { ended: true }, castOverlay: { querySelector: () => text }, updateRemoteTime() {}, soda: { power: p.power } };
  ctx.handOffTo = () => undefined; // no TV waiting
  vm.createContext(withTvRequest(withCastIcons(ctx)));
  vm.runInContext('function onTime(ev) { switch (ev.type) {' + slice("    case 'time':", "    case 'status':") + '} }', ctx);
  vm.runInContext('onTime({ type: "time", cur: 1, dur: 100 })', ctx);
  assert.deepEqual(p.log, ['block']);
  assert.equal(ctx.st.ended, false);
});

test('a new cast takes the lock again', () => {
  const p = powerLog();
  const ctx = { st: { ended: true }, soda: { power: p.power }, clearHandBack() {} };
  ctx.handOffTo = () => undefined; // no TV waiting
  vm.createContext(withTvRequest(withCastIcons(ctx)));
  vm.runInContext(slice('function castStarted() {', '\n'), ctx);
  vm.runInContext('castStarted()', ctx);
  assert.deepEqual(p.log, ['block']);
});

test('another episode of the torrent takes the lock again', () => {
  const p = powerLog();
  const ctx = { engine: 'mpv', advancing: false, st: { ended: true }, flushProgress() {}, torrentQueue: [{ index: 3, name: 'b.mkv' }], torrentIdx: 0, torrentBase: null, clearTorrentNotice() {}, syncNavButtons() {},
    settings: {}, soda: { power: p.power, torrent: { selectFile() {} } } };
  ctx.handOffTo = () => undefined; // no TV waiting
  vm.createContext(withTvRequest(withCastIcons(ctx)));
  vm.runInContext(slice('function selectTorrentFile(index) {', '\nconst seekBuffered'), ctx);
  vm.runInContext('selectTorrentFile(3)', ctx);
  assert.deepEqual(p.log, ['block']);
});

test('opening a file, a torrent or a stream site still takes the lock', () => {
  for (const fn of ['function open(src, opts) {', 'function startTorrent(s) {']) {
    assert.match(slice(fn, '\n}'), /soda\.power\.block\(\)/, fn);
  }
  assert.match(slice('stream-site page', 'soda.player.openSite(s,'), /soda\.power\.block\(\)/);
});
