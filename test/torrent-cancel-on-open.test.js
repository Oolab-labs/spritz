'use strict';
// Opening a local file or URL while a torrent is still connecting (or playing) must retire that torrent.
// Before the fix routeSource never touched torrentActive, so the old torrent's late torrent:ready loaded
// over the file the user had just opened, its metadata popped the episode picker on top of it, and a
// META/STALL timeout error ran stop() and dropped the user on the home screen.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const withTvRequest = require('./helpers/tv-request-ctx');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');

function classList(initial) {
  const set = new Set(initial || []);
  return { add: (...c) => c.forEach((x) => set.add(x)), remove: (...c) => c.forEach((x) => set.delete(x)), contains: (c) => set.has(c) };
}
function el(hidden) { return { classList: classList(hidden ? ['hidden'] : []), textContent: '', innerHTML: '', appendChild() {}, replaceChildren() {} }; }

function fixture() {
  const handlers = {};
  const calls = { load: [], cancel: 0, add: [], stop: 0, opened: [], langReset: 0 };
  const on = (name) => (fn) => { handlers[name] = fn; };
  const ctx = { SpritzPackOrder: require('../src/renderer/pack-order'), // its own script in the page
    SpritzLocalPath: require('../src/renderer/local-path'), PLATFORM: '', // and this one
    engine: 'mpv', sourceIntent: 0, folderIntent: 0, torrentActive: false, mpvLive: false, replacingLive: false, settings: {}, st: {},
    playQueue: [], torrentQueue: [], torrentIdx: -1, pendingTorrentFile: null, torrentBase: null,
    resetLangPrefForNewFile: () => { calls.langReset++; },
    flushProgress() {}, clearTorrentNotice() {}, toastOver() {}, clearErrorStop() {}, leaveReceiver() {}, paintBuffered() {}, updateQuality() {},
    applyRouteHints() {}, isPlaylistFile: () => false, titleFromSrc: (s) => s, hideResume() {}, syncNavButtons() {},
    youtubeId: () => null, skipSponsors: false, showIcon() {}, showSpinner() {}, closeMenus() {}, toast() {}, showTorrentNotice() {},
    scheduleErrorStop() {}, isDirectMedia: () => true, prettyBytes: (n) => String(n), console: { warn() {}, error() {} },
    SpritzEpisodeKey: { make: (s, i) => s + '#' + i },
    isTorrentSrc: (s) => /^magnet:/i.test(String(s).trim()),
    open: (s) => calls.opened.push(s),
    stop: () => { calls.stop++; },
    home: el(false), player: el(true), torrentStatus: el(true), torrentModal: el(true), torrentFileList: el(false), playerTitle: el(false),
    controls: el(false), $: () => null,
    document: { createElement: () => ({ dataset: {}, addEventListener() {}, appendChild() {}, textContent: '' }), createTextNode: () => ({}) },
    soda: {
      power: { block() {} },
      player: { load: (u) => calls.load.push(u), openSite() {}, onNotice: on('notice') },
      torrent: {
        add: (s) => calls.add.push(s), cancel: () => { calls.cancel++; }, selectFile() {},
        onMetadata: on('metadata'), onProgress: on('progress'), onReady: on('ready'), onWarning: on('warning'), onError: on('error')
      },
      history: { remove() {} }
    }
  };
  ctx.handOffTo = () => undefined; // no TV waiting
  vm.createContext(withTvRequest(ctx));
  vm.runInContext(source.slice(source.indexOf('function startTorrent('), source.indexOf('torrentCancel.addEventListener(')) + '\nthis.route = routeSource;', ctx);
  return { ctx, handlers, calls };
}
const META = { files: [{ index: 0, name: 'E01.mkv', length: 1, playable: true }, { index: 1, name: 'E02.mkv', length: 1, playable: true }] };

test('opening a local file while a magnet connects cancels the torrent and ignores its late events', () => {
  const { ctx, handlers, calls } = fixture();
  ctx.route('magnet:?xt=urn:btih:AAA');
  assert.equal(ctx.torrentActive, true);
  ctx.route('/Users/me/Movies/film.mkv');
  assert.deepEqual(calls.opened, ['/Users/me/Movies/film.mkv']);
  assert.equal(calls.cancel, 1, 'the torrent left behind must be cancelled in main');
  assert.equal(ctx.torrentActive, false);
  assert.equal(ctx.torrentStatus.classList.contains('hidden'), true, 'the torrent pill must not stay over the new file');

  handlers.ready({ url: 'http://127.0.0.1:9/torrent/0' });
  assert.deepEqual(calls.load, [], 'a late torrent:ready must not replace the file the user opened');
  assert.equal(calls.langReset, 0, 'nor reset the language guards of the file the user opened');
  handlers.metadata(META);
  assert.equal(ctx.torrentModal.classList.contains('hidden'), true, 'late metadata must not pop the episode picker');
  handlers.error({ message: 'No peers' });
  assert.equal(calls.stop, 0, 'a late torrent timeout must not stop the new playback');
});

test('a torrent that is still the current source keeps its picker and its ready load', () => {
  const { ctx, handlers, calls } = fixture();
  ctx.route('magnet:?xt=urn:btih:AAA');
  handlers.metadata(META);
  assert.equal(ctx.torrentModal.classList.contains('hidden'), false);
  handlers.ready({ url: 'http://127.0.0.1:9/torrent/0' });
  assert.deepEqual(calls.load, ['http://127.0.0.1:9/torrent/0']);
  assert.equal(calls.langReset, 1, 'the loaded episode gets the show language again (a pack switch skips routeSource)');
  // one magnet replacing another is main's torrent:add to retire, not a cancel from here
  ctx.route('magnet:?xt=urn:btih:BBB');
  assert.equal(calls.cancel, 0);
  assert.equal(ctx.torrentActive, true);
});
