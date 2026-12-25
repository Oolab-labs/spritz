'use strict';
// A multi-file torrent's episode list outlived the torrent when the next thing opened was a queue (multi-select
// in Open, or an .m3u/.pls playlist). enqueue() routes with fromQueue = true, and the only place that cleared
// torrentQueue/torrentIdx sat inside routeSource's user-open branch, so the clear was skipped. routeSource had
// already cancelled the torrent, yet nextTarget()/playPrev() still took the torrent branch first: Up Next offered
// "Next in this torrent" with an old episode, Next called selectTorrentFile on the dead torrent, the spinner never
// stopped and the queue never moved on.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const withTvRequest = require('./helpers/tv-request-ctx');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');

function body(name) {
  const start = source.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name + ' exists');
  let depth = 0, i = source.indexOf('{', start);
  for (; i < source.length; i++) { if (source[i] === '{') depth++; else if (source[i] === '}' && --depth === 0) break; }
  return source.slice(start, i + 1);
}
function classList(initial) {
  const set = new Set(initial || []);
  return { add: (...c) => c.forEach((x) => set.add(x)), remove: (...c) => c.forEach((x) => set.delete(x)), contains: (c) => set.has(c) };
}
function el(hidden) { return { classList: classList(hidden ? ['hidden'] : []), textContent: '', innerHTML: '', appendChild() {}, replaceChildren() {} }; }

function fixture() {
  const handlers = {};
  const calls = { selectFile: [], opened: [], spinner: 0, activated: [] };
  const on = (name) => (fn) => { handlers[name] = fn; };
  const ctx = { SpritzPackOrder: require('../src/renderer/pack-order'), // its own script in the page
    SpritzLocalPath: require('../src/renderer/local-path'), PLATFORM: '', // and this one
    engine: 'mpv', advancing: false, sourceIntent: 0, folderIntent: 0, torrentActive: false, settings: {}, st: {},
    playQueue: [], qIndex: -1, detachedQueueSource: null, currentLocalPath: null,
    torrentQueue: [], torrentIdx: -1, pendingTorrentFile: null, torrentBase: null,
    flushProgress() {}, clearTorrentNotice() {}, toastOver() {}, clearErrorStop() {}, leaveReceiver() {}, paintBuffered() {}, updateQuality() {},
    applyRouteHints() {}, isPlaylistFile: () => false, titleFromSrc: (s) => s, hideResume() {}, syncNavButtons() {},
    youtubeId: () => null, skipSponsors: false, showIcon() {}, showSpinner() { calls.spinner++; }, closeMenus() {}, toast() {}, showTorrentNotice() {},
    scheduleErrorStop() {}, isDirectMedia: () => true, prettyBytes: (n) => String(n), console: { warn() {}, error() {} },
    SpritzEpisodeKey: { make: (s, i) => s + '#' + i },
    isTorrentSrc: (s) => /^magnet:/i.test(String(s).trim()),
    open: (s) => calls.opened.push(s),
    activateQueueItem: (n) => calls.activated.push(n),
    stop() {},
    home: el(false), player: el(true), torrentStatus: el(true), torrentModal: el(true), torrentFileList: el(false), playerTitle: el(false),
    controls: el(false), $: () => null,
    document: { createElement: () => ({ dataset: {}, addEventListener() {}, appendChild() {}, textContent: '' }), createTextNode: () => ({}) },
    soda: {
      power: { block() {} },
      player: { load() {}, openSite() {}, onNotice: on('notice') },
      torrent: {
        add() {}, cancel() {}, selectFile: (i) => calls.selectFile.push(i),
        onMetadata: on('metadata'), onProgress: on('progress'), onReady: on('ready'), onWarning: on('warning'), onError: on('error')
      },
      history: { remove() {} }
    }
  };
  vm.createContext(withTvRequest(ctx));
  vm.runInContext(source.slice(source.indexOf('function startTorrent('), source.indexOf('torrentCancel.addEventListener('))
    + '\n' + body('enqueue') + '\n' + body('nextTarget') + '\n' + body('playPrev')
    + '\nthis.route = routeSource; this.enqueue = enqueue; this.nextTarget = nextTarget; this.playPrev = playPrev; this.pick = selectTorrentFile;', ctx);
  return { ctx, handlers, calls };
}
const META = { files: [0, 1, 2].map((i) => ({ index: i, name: 'Show.S01E0' + (i + 1) + '.mkv', length: 1, playable: true })) };

test('a queue opened after a pack episode advances through the queue, not into the cancelled torrent', () => {
  const { ctx, handlers, calls } = fixture();
  ctx.route('magnet:?xt=urn:btih:AAA');
  handlers.metadata(META);
  ctx.pick(1); // watching episode 2 of the pack
  assert.equal(ctx.nextTarget().from, 'torrent', 'sanity: inside the pack, Next is the next episode');

  ctx.enqueue(['/Users/me/a.mkv', '/Users/me/b.mkv']); // multi-select in Open (a playlist file ends here too)
  assert.deepEqual(calls.opened, ['/Users/me/a.mkv']);
  assert.equal(ctx.torrentActive, false, 'sanity: the torrent was cancelled');

  const t = ctx.nextTarget();
  assert.equal(t && t.from, 'queue', 'Up Next must offer the queue, not an episode of the cancelled torrent');
  assert.equal(t.title, '/Users/me/b.mkv');
  const before = calls.selectFile.length, spun = calls.spinner;
  t.go();
  assert.deepEqual(calls.activated, [1], 'Next plays the second queued file');
  assert.equal(calls.selectFile.length, before, 'no selectFile on a torrent main no longer has');
  assert.equal(calls.spinner, spun, 'no spinner that nothing will ever stop');
});

test('Prev in that queue does not step back into the cancelled torrent either', () => {
  const { ctx, handlers, calls } = fixture();
  ctx.route('magnet:?xt=urn:btih:AAA');
  handlers.metadata(META);
  ctx.pick(2);
  ctx.enqueue(['/Users/me/a.mkv', '/Users/me/b.mkv'], 1);
  const before = calls.selectFile.length;
  ctx.playPrev();
  assert.equal(calls.selectFile.length, before);
  assert.deepEqual(calls.activated, [0]);
});

test('a queued magnet keeps the torrent playlist (its own metadata repopulates it)', () => {
  const { ctx, handlers } = fixture();
  ctx.enqueue(['magnet:?xt=urn:btih:BBB', '/Users/me/a.mkv']);
  handlers.metadata(META);
  ctx.pick(0);
  assert.equal(ctx.nextTarget().from, 'torrent');
});
