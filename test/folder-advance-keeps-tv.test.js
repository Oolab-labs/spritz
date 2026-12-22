'use strict';
// Found on the LG 2026-12-07: with a local folder playing on Spritz Receiver, the end of Show.S01E02 on the TV
// moved on to Show.S01E03 but played it on the Mac. The folder's next episode was opened like a manual open,
// and a manual open cancels any pending "continue on this TV" (receiverAdvanceId, and castAdvanceHost for
// Google Cast). An automatic next episode must keep it; a real manual open must still cancel it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');

function route(opts) {
  const ctx = { engine: 'mpv', torrentActive: false, clearErrorStop() {}, clearTorrentNotice() {}, toastOver() {}, flushProgress() {}, applyRouteHints() {}, sourceIntent: 0, folderIntent: 0,
    st: {}, paintBuffered() {}, updateQuality() {}, isPlaylistFile: () => false, isTorrentSrc: () => false,
    playQueue: [], receiverAdvanceId: 'lg', castAdvanceHost: '192.168.1.5' };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('function routeSource('), source.indexOf('soda.player.onNotice(')) + '\nthis.route = routeSource;', ctx);
  try { ctx.route('/Show/Show.S01E03.mp4', false, opts); } catch (e) { /* the rest of the load needs the whole app */ }
  return ctx;
}

test('the next episode from the folder keeps the TV it should continue on', () => {
  const ctx = route({ autoNext: true });
  assert.equal(ctx.receiverAdvanceId, 'lg');
  assert.equal(ctx.castAdvanceHost, '192.168.1.5');
  assert.deepEqual(Array.from(ctx.playQueue), ['/Show/Show.S01E03.mp4']); // otherwise still a fresh single-item queue
});

test('a manual open still cancels it', () => {
  const ctx = route(undefined);
  assert.equal(ctx.receiverAdvanceId, null);
  assert.equal(ctx.castAdvanceHost, null);
});

test('playNext opens the folder episode as an automatic next', async () => {
  const calls = [];
  const ctx = { sourceIntent: 0, folderIntent: 0, playQueue: [], qIndex: -1, detachedQueueSource: null, advancing: true,
    settings: { repeat: 'off', shuffle: false }, torrentQueue: [], torrentIdx: -1, castAdvanceHost: null,
    currentLocalPath: '/Show/Show.S01E02.mp4', routeSource: (...a) => calls.push(a), showEnded() {},
    soda: { fsSiblings: async () => ({ next: '/Show/Show.S01E03.mp4' }) } };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('function removeQueueItem('), source.indexOf('// Prev/Next + playlist buttons')) + '\nthis.next = playNext;', ctx);
  ctx.next(); await new Promise(setImmediate);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], '/Show/Show.S01E03.mp4');
  assert.equal(calls[0][2] && calls[0][2].autoNext, true);
});
