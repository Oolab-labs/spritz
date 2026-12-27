'use strict';
// Continue Watching must resume where you left off, and an unanswered resume offer must not
// overwrite the saved place. Measured on rc.18 (player-ux-study): clicking a card at 5:04 started
// at 0:00, the "Resume" pill hid after 8 s, and the 5 s history save then replaced 304.5 with 11.0.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');

function resumeHarness({ pending = null, saved = { pos: 304.5, dur: 634 } } = {}) {
  const offers = [], seeks = [], saves = [];
  const ctx = { currentKey: '/A.mp4', currentTitle: 'A', engine: 'mpv', resumeReady: false, lastSaveT: 0,
    pendingResume: pending, resumeFloor: 0, handBackNote: null, st: { duration: 634 },
    subtitleOwner: () => ({}), ownsSubtitle: () => true, showResume: (pos) => offers.push(pos),
    updateNowPlaying() {},
    soda: { history: { get: async () => saved, save: (k, pos) => saves.push(pos) },
      player: { seek: (pos) => seeks.push(pos) } } };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('async function maybeOfferResume()'), source.indexOf('let resumeOwner =')) +
    '\n' + source.slice(source.indexOf('function remoteSeek('), source.indexOf('soda.media.onCommand')) +
    '\nthis.offer = maybeOfferResume; this.save = saveProgress; this.remoteSeek = remoteSeek;', ctx);
  return { ctx, offers, seeks, saves };
}

test('a Continue Watching open seeks straight to the saved place, with no pill', async () => {
  const { ctx, offers, seeks } = resumeHarness({ pending: '/A.mp4' });
  await ctx.offer();
  assert.deepEqual(seeks, [304.5]);
  assert.deepEqual(offers, []);
  assert.equal(ctx.pendingResume, null);
});

test('a direct resume meant for another source does not seek this one', async () => {
  const { ctx, offers, seeks } = resumeHarness({ pending: '/B.mp4' });
  await ctx.offer();
  assert.deepEqual(seeks, []);
  assert.deepEqual(offers, [304.5]);
});

test('an unanswered resume offer keeps the saved place', async () => {
  const { ctx, offers, saves } = resumeHarness();
  await ctx.offer();
  assert.deepEqual(offers, [304.5]);
  for (const t of [2, 6, 11, 200]) { ctx.lastSaveT = 0; ctx.save(t); }
  assert.deepEqual(saves, []); // 304.5 survives playback from the start
  ctx.lastSaveT = 0; ctx.save(310);
  assert.deepEqual(saves, [310]); // past the saved place, progress is saved again
});

test('a deliberate seek lifts the floor, so the new place is saved', async () => {
  const { ctx, saves } = resumeHarness();
  await ctx.offer();
  ctx.remoteSeek(60);
  ctx.lastSaveT = 0; ctx.save(65);
  assert.deepEqual(saves, [65]);
});

test('Continue Watching cards ask routeSource to resume, by click and by key', async () => {
  const calls = [], handlers = [];
  const element = () => ({ style: {}, isConnected: true, classList: { add() {}, remove() {} }, appendChild() {}, setAttribute() {},
    addEventListener: (type, fn) => handlers.push({ type, fn }), replaceChild() {} });
  const ctx = { SpritzEpisodeKey: require('../src/renderer/episode-key'), SpritzLocalPath: require('../src/renderer/local-path'), PLATFORM: '', continueWatching: element(), cwRow: element(), titleFromSrc: s => s,
    routeSource: (...args) => calls.push(args),
    document: { createElement: element },
    soda: { history: { recents: async () => [{ src: '/a.mp4', pos: 304.5, dur: 634 }] }, thumbAt: async () => null } };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('let continueWatchingRevision ='), source.indexOf('// ---- SponsorBlock')) + '\nthis.render = renderContinueWatching;', ctx);
  await ctx.render(); await new Promise(setImmediate);
  handlers.find(h => h.type === 'click').fn();
  handlers.find(h => h.type === 'keydown').fn({ key: 'Enter', preventDefault() {} });
  assert.equal(calls.length, 2);
  for (const [src, fromQueue, opts] of calls) {
    assert.equal(src, '/a.mp4'); assert.ok(!fromQueue); assert.equal(opts && opts.resume, true);
  }
});
