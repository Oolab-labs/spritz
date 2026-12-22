'use strict';
// Next, Previous or the playlist on the Mac, in a torrent season pack that is playing on the TV. The pack switch never
// told the TV to let go: its stream was pulled from under it and it showed "Can't play" while the Mac still said
// "Playing on TV" (LG, 2026-12-22). A folder episode stops the TV first and opens on the Mac; a pack now does the same.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const EK = require('../src/renderer/episode-key');
const MAGNET = 'magnet:?xt=urn:btih:abc&dn=Show.S01';
const slice = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return src.slice(a, b); };

function win(over = {}) {
  const calls = [], el = () => ({ textContent: '', classList: { add() {}, remove() {}, toggle() {} } });
  const ctx = Object.assign({ SpritzEpisodeKey: EK, engine: 'receiver', activeReceiver: { id: 'lg', mediaId: 'm2', source: 1, position: 300 },
    receiverSelection: 0, sourceIntent: 1, torrentBase: MAGNET, torrentIdx: 1, settings: { repeat: 'off', shuffle: false },
    torrentQueue: [1, 2, 3].map((n) => ({ index: n, name: `Show.S01E0${n}.mkv` })), currentKey: EK.make(MAGNET, 2), currentTitle: 'Show.S01E02',
    resumeReady: true, resumeFloor: 0, advancing: false, lastRemotePos: 300, lastRemoteDur: 1500, lastSaveT: 0, st: { duration: 1500, currentTime: 0, ended: false },
    playerTitle: el(), castOverlay: el(), volSlider: {}, muteBtn: {}, document: { body: el() }, setPlaybackEngine: (e) => { ctx.engine = e; },
    showSpinner() {}, hideResume() {}, clearTorrentNotice() {}, syncNavButtons() {}, refreshCast() {}, toast() {},
    soda: { power: { block() {} }, history: { save: (k, pos) => calls.push(`save ${k === EK.make(MAGNET, 2) ? 'E02' : k} ${pos}`), remove() {} },
      receiver: { command: async (id, c) => { calls.push(`${c} ${id}`); return { ok: true }; } }, torrent: { selectFile: (i) => calls.push('open ' + i) } } }, over);
  vm.createContext(ctx);
  vm.runInContext(slice('function saveProgress(', 'let resumeOwner =') + slice('function selectTorrentFile(', 'const seekBuffered =') +
    slice('function nextTarget(', 'function askFolderNext(') + slice('function playNext(', '// Prev/Next + playlist buttons') +
    slice('async function leaveReceiver(', '// The receiver is already idle'), ctx);
  return { ctx, calls };
}

for (const [name, press, opened] of [['Next', 'playNext', 3], ['Previous', 'playPrev', 1]]) {
  test(name + ' on the Mac stops the TV before the new episode opens here', () => {
    const { ctx, calls } = win();
    ctx[press]();
    assert.deepEqual(calls, ['save E02 300', 'stop lg', 'open ' + opened], 'the place is saved, the TV let go, then the episode opened');
    assert.equal(ctx.activeReceiver, null);
    assert.equal(ctx.engine, 'mpv');
  });
}

test('an episode chosen on the TV is handed over without a stop', () => {
  const { ctx, calls } = win();
  ctx.leaveReceiver(false, true); // as tvEpisode and tvEpisodePick do: the TV keeps its card up
  ctx.selectTorrentFile(3);
  assert.deepEqual(calls.filter((c) => c.startsWith('stop')), []);
  assert.ok(calls.includes('open 3'));
});

test('playing on the Mac, a pack switch sends the TV nothing', () => {
  const { ctx, calls } = win({ engine: 'mpv', activeReceiver: null });
  ctx.playNext();
  assert.deepEqual(calls.filter((c) => c.startsWith('stop')), []);
});
