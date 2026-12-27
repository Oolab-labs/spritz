'use strict';
// A season pack is one magnet with many episodes. History used to be keyed by the magnet alone, so every
// episode shared one title and one resume point: the card showed the pack name, finishing episode 1
// deleted the whole pack's place, and a card click reopened the chooser and applied the saved time to
// whichever file was picked. Each episode now has its own key, title and resume point, and its card
// reopens that episode directly.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const EK = require('../src/renderer/episode-key');

const MAGNET = 'magnet:?xt=urn:btih:abc&dn=Show.S01.1080p';

test('episode keys round-trip and leave plain sources alone', () => {
  const k = EK.make(MAGNET, 7);
  assert.notEqual(k, MAGNET);
  assert.deepEqual(EK.split(k), { src: MAGNET, fileIndex: 7 });
  assert.deepEqual(EK.split(MAGNET), { src: MAGNET, fileIndex: null });
  assert.deepEqual(EK.split('/Movies/a.mp4'), { src: '/Movies/a.mp4', fileIndex: null });
});

const classList = () => ({ add() {}, remove() {}, toggle() {}, contains: () => false });
function torrentHarness({ pendingFile = null } = {}) {
  let onMeta; const calls = [], removed = [];
  const ctx = { SpritzEpisodeKey: EK, engine: 'mpv', torrentActive: true, torrentQueue: [], torrentIdx: -1, torrentBase: MAGNET, pendingTorrentFile: pendingFile,
    currentKey: MAGNET, currentTitle: 'Show.S01.1080p', lastSaveT: 9, resumeReady: true, advancing: false, st: { ended: false }, flushProgress() {},
    playerTitle: { textContent: '' }, hideResume() {}, clearTorrentNotice() {}, syncNavButtons() {}, showSpinner() {}, closeMenus() {},
    SpritzPackOrder: require('../src/renderer/pack-order'), // its own script in the page
    prettyBytes: String, torrentFileList: { innerHTML: '', appendChild() {} }, torrentModal: { classList: { add() {}, remove: () => calls.push('chooser') } },
    document: { createElement: () => ({ dataset: {}, addEventListener() {}, appendChild() {}, classList: classList() }) },
    settings: {}, soda: { power: { block() {}, unblock() {} }, history: { remove: (k) => removed.push(k) },
      torrent: { onMetadata: (fn) => { onMeta = fn; }, selectFile: (i) => calls.push(['select', i]) } } };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('soda.torrent.onMetadata((m) => {'), source.indexOf('const seekBuffered =')) + '\nthis.select = selectTorrentFile;', ctx);
  const files = [{ index: 4, name: 'Show.S01E02.mkv', playable: true, length: 1 }, { index: 3, name: 'Show.S01E01.mkv', playable: true, length: 1 },
    { index: 9, name: 'Show.S01E01.srt', playable: false, length: 1 }];
  onMeta({ files });
  return { ctx, calls, removed };
}

test('choosing an episode gives it its own key and title', () => {
  const { ctx, removed } = torrentHarness();
  ctx.select(4);
  assert.equal(ctx.currentKey, EK.make(MAGNET, 4));
  assert.equal(ctx.currentTitle, 'Show.S01E02');
  assert.equal(ctx.playerTitle.textContent, 'Show.S01E02');
  assert.equal(ctx.resumeReady, false); // the new episode's own place is read before anything saves
  assert.deepEqual(removed, [MAGNET]);   // the old pack-wide entry meant nothing; it goes once
  ctx.select(3);
  assert.deepEqual(removed, [MAGNET]);
});

test('a card for an episode opens that episode without the chooser', () => {
  const { calls } = torrentHarness({ pendingFile: 4 });
  assert.deepEqual(calls, [['select', 4]]);
});

test('without a pending episode a pack shows the chooser', () => {
  const { calls } = torrentHarness();
  assert.deepEqual(calls, ['chooser']);
});

test('a pending episode that is no longer in the torrent falls back to the chooser', () => {
  const { calls } = torrentHarness({ pendingFile: 42 });
  assert.deepEqual(calls, ['chooser']);
});

function cards(items) {
  const handlers = [], calls = [], names = [];
  const element = () => { const n = { style: {}, isConnected: true, classList: classList(), appendChild() {}, setAttribute() {}, replaceChild() {},
    addEventListener: (type, fn) => handlers.push({ type, fn }) };
    Object.defineProperty(n, 'textContent', { set: (v) => { if (n.className === 'cw-name') names.push(v); }, get: () => '' }); return n; };
  const ctx = { SpritzEpisodeKey: EK, SpritzLocalPath: require('../src/renderer/local-path'), PLATFORM: '', continueWatching: element(), cwRow: element(), titleFromSrc: (s) => s,
    routeSource: (...a) => calls.push(a), document: { createElement: element },
    soda: { power: { block() {}, unblock() {} }, history: { recents: async () => items }, thumbAt: async () => null } };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('let continueWatchingRevision ='), source.indexOf('// ---- SponsorBlock')) + '\nthis.render = renderContinueWatching;', ctx);
  return { ctx, handlers, calls, names };
}

test('an episode card reopens its pack at that episode, with resume', async () => {
  const c = cards([{ src: EK.make(MAGNET, 4), title: 'Show.S01E02', pos: 600, dur: 1300 }]);
  await c.ctx.render(); await new Promise(setImmediate);
  c.handlers.find((h) => h.type === 'click').fn();
  assert.deepEqual(JSON.parse(JSON.stringify(c.calls)), [[MAGNET, false, { resume: true, fileIndex: 4 }]]); // objects from the vm realm
});

test('one card per pack: the most recent episode', async () => {
  const c = cards([{ src: EK.make(MAGNET, 4), title: 'Show.S01E02', pos: 600, dur: 1300 },
    { src: EK.make(MAGNET, 3), title: 'Show.S01E01', pos: 900, dur: 1300 }, { src: '/a.mp4', title: 'a', pos: 60, dur: 600 }]);
  await c.ctx.render(); await new Promise(setImmediate);
  assert.deepEqual(c.names, ['Show.S01E02', 'a']);
});
