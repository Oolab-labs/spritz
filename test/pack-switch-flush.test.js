'use strict';
// Switching episodes inside a season pack must save the exact place of the one being left, as routeSource()
// and stop() do since rc.19. selectTorrentFile() changed the key straight away, so the episode being left kept
// only its last save, throttled to one per 5 s: Continue Watching and the resume offer came back up to 5 s
// before where the viewer picked the next episode. A pack switch never goes through routeSource().
// A finished episode (history already removed at EOF) must not be written back by the Up Next advance.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const EK = require('../src/renderer/episode-key');

const MAGNET = 'magnet:?xt=urn:btih:abc&dn=Show.S01.1080p';
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function harness(over = {}) {
  const saves = [];
  const ctx = Object.assign({ SpritzEpisodeKey: EK, engine: 'mpv', torrentBase: MAGNET,
    torrentQueue: [{ index: 3, name: 'Show.S01E01.mkv' }, { index: 4, name: 'Show.S01E02.mkv' }], torrentIdx: 0,
    currentKey: EK.make(MAGNET, 3), currentTitle: 'Show.S01E01', resumeReady: true, resumeFloor: 0, advancing: false,
    lastRemotePos: 0, lastRemoteDur: 0, st: { duration: 1500, currentTime: 0, ended: false },
    playerTitle: { textContent: '' }, hideResume() {}, clearTorrentNotice() {}, syncNavButtons() {}, leaveReceiver() {},
    settings: {}, soda: { power: { block() {}, unblock() {} }, history: { save: (k, pos, dur) => saves.push([k, pos, dur]), remove() {} }, torrent: { selectFile() {} } } }, over);
  ctx.lastSaveT = 1e12 - 4000; // the last throttled save was 4 s ago
  ctx.Date = { now: () => 1e12 };
  vm.createContext(ctx);
  vm.runInContext(slice('function saveProgress(', 'let resumeOwner =') +
    slice('function selectTorrentFile(', 'const seekBuffered =') + '\nthis.select = selectTorrentFile;', ctx);
  return { ctx, saves };
}

test('picking another episode saves the exact place of the one being left, under its own key', () => {
  const { ctx, saves } = harness();
  ctx.st.currentTime = 612.4;
  ctx.select(4);
  assert.deepEqual(saves, [[EK.make(MAGNET, 3), 612.4, 1500]]);
  assert.equal(ctx.currentKey, EK.make(MAGNET, 4));
});

test('during a cast the switch saves the TV position the Mac last heard', () => {
  const { ctx, saves } = harness({ engine: 'receiver', lastRemotePos: 300.5, lastRemoteDur: 1500 });
  ctx.select(4);
  assert.deepEqual(saves, [[EK.make(MAGNET, 3), 300.5, 1500]]);
});

test('Up Next after a finished episode does not write the finished one back', () => {
  for (const state of [{ ended: true, advancing: true }, { ended: false, advancing: true }, { ended: true, advancing: false }]) {
    const { ctx, saves } = harness({ advancing: state.advancing });
    ctx.st.currentTime = 1499.8; ctx.st.ended = state.ended;
    ctx.select(4);
    assert.deepEqual(saves, [], JSON.stringify(state));
  }
});
