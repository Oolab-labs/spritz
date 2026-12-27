'use strict';
// A Continue Watching card for a local file that is gone opened nothing (0:00/0:00). Found in the rc.19 hardware
// pass: a deleted test folder's episode kept a card. Gone files are hidden, not forgotten: history keeps them, so a
// card comes back when the file or its drive does.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');

test('recents mark local files that no longer exist, and only those', async () => {
  const { markMissing } = require('../src/main/recent-files');
  const there = new Set(['/films/here.mkv']);
  const input = [
    { src: '/films/here.mkv', pos: 60, dur: 600 },
    { src: '/films/gone.mkv', pos: 60, dur: 600 },
    { src: 'magnet:?xt=urn:btih:abc', pos: 60, dur: 600 },
    { src: 'https://example.com/a.m3u8', pos: 60, dur: 600 },
  ];
  const out = await markMissing(input, (p) => there.has(p));
  assert.deepEqual(out.map((e) => !!e.missing), [false, true, false, false]);
  assert.equal(input[1].missing, undefined, 'the stored entry is not changed');
});

test('a check that throws counts as present, so a card is never hidden by an error', async () => {
  const { markMissing } = require('../src/main/recent-files');
  const out = await markMissing([{ src: '/films/x.mkv' }], () => { throw new Error('EACCES'); });
  assert.equal(out[0].missing, undefined);
});

test('the history:recents handler marks missing files', () => {
  assert.match(main, /ipcMain\.handle\('history:recents'[^\n]*markMissing\(history\.recents\(n, /);
});

test('Continue Watching leaves out entries whose file is missing', async () => {
  const cards = [];
  const element = () => ({ style: {}, isConnected: true, classList: { add() {}, remove() {} }, setAttribute(k, v) { if (k === 'aria-label') cards.push(v); },
    appendChild() {}, addEventListener() {}, replaceChild() {} });
  const ctx = { SpritzEpisodeKey: require('../src/renderer/episode-key'), SpritzLocalPath: require('../src/renderer/local-path'), PLATFORM: '', continueWatching: element(), cwRow: element(), titleFromSrc: (s) => s,
    routeSource() {}, document: { createElement: element },
    soda: { history: { recents: async () => [
      { src: '/gone.mp4', title: 'Gone', pos: 60, dur: 600, missing: true },
      { src: '/here.mp4', title: 'Here', pos: 60, dur: 600 },
    ] }, thumbAt: async () => null } };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('let continueWatchingRevision ='), source.indexOf('// ---- SponsorBlock')) + '\nthis.render = renderContinueWatching;', ctx);
  await ctx.render();
  assert.deepEqual(cards, ['Here, 10% watched. Resume']);
});
