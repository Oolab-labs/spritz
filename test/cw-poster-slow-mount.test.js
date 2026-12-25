'use strict';
// markMissing (PR #134) lets a Continue Watching card through when its file check does not answer in time: a stale
// SMB/NFS mount or a sleeping disk must never hide a card. But the renderer then asked main for that card's poster,
// and thumb:at stats the file synchronously (localMediaPath, then the revision stat) before its cache lookup. So the
// very files the async check was made to tolerate froze main again, once per such card, at launch and after every
// Stop. A card whose check timed out is marked slow, and Continue Watching shows it without asking for a poster.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');

test('a check that times out marks the entry slow; answered checks do not', async () => {
  const { markMissing } = require('../src/main/recent-files');
  const input = [{ src: '/Volumes/nas/a.mkv' }, { src: '/films/here.mkv' }, { src: '/films/gone.mkv' }, { src: 'magnet:?xt=urn:btih:abc' }];
  const out = await markMissing(input, (p) => (p.startsWith('/Volumes/nas') ? new Promise(() => {}) : p === '/films/here.mkv'), 50);
  assert.equal(out[0].slow, true, 'an unanswered check is marked slow');
  assert.equal(out[0].missing, undefined, 'and still never hides the card');
  assert.equal(out[1].slow, undefined);
  assert.equal(out[2].slow, undefined);
  assert.equal(out[2].missing, true);
  assert.equal(out[3].slow, undefined);
  assert.equal(input[0].slow, undefined, 'the stored entry is not changed');
});

test('Continue Watching shows a slow card but does not ask main for its poster', async () => {
  const cards = [], posters = [];
  const element = () => ({ style: {}, isConnected: true, classList: { add() {}, remove() {} }, setAttribute(k, v) { if (k === 'aria-label') cards.push(v); },
    appendChild() {}, addEventListener() {}, replaceChild() {} });
  const ctx = { SpritzEpisodeKey: require('../src/renderer/episode-key'), SpritzLocalPath: require('../src/renderer/local-path'), PLATFORM: '', continueWatching: element(), cwRow: element(), titleFromSrc: (s) => s,
    routeSource() {}, document: { createElement: element },
    soda: { history: { recents: async () => [
      { src: '/Volumes/nas/slow.mkv', title: 'Slow', pos: 60, dur: 600, slow: true },
      { src: '/films/here.mkv', title: 'Here', pos: 60, dur: 600 },
    ] }, thumbAt: async (src) => { posters.push(src); return null; } } };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('let continueWatchingRevision ='), source.indexOf('// ---- SponsorBlock')) + '\nthis.render = renderContinueWatching;', ctx);
  await ctx.render();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(cards, ['Slow, 10% watched. Resume', 'Here, 10% watched. Resume'], 'the slow card is still shown');
  assert.deepEqual(posters, ['/films/here.mkv'], 'no poster request reaches main for the slow file');
});
