'use strict';
// A second cast:load while the first is still resolving. The realistic trigger is a torrent MP4 whose index
// sits at the tail: ensureIndexForCast can wait up to 90 s, the renderer's watchdog says "Try again" at 45 s,
// and the cast menu stays clickable. The second resolve's serveMkv cancels the first preparation, whose
// callback fires cb(null). The first cast:load's only stale check was loadGen, which a re-pick does not bump,
// so it ran castFailedLocal: a false "can't be cast" error whose hideSpinner() cleared the second attempt's
// watchdog (and, from a live cast, reloaded the film on the Mac). A DLNA pick during the wait was worse: the
// late Chromecast resolve still ran doCastLoad and cast to the first TV as well.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');

const mainSrc = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const slice = (from, to) => { const a = mainSrc.indexOf(from), b = mainSrc.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return mainSrc.slice(a, b); };

function harness() {
  let handler;
  const resolves = [], loads = [], failures = [];
  const ctx = {
    loadGen: 1, mpvLastUrl: 'http://127.0.0.1:9000/0/film.mp4', castUrl: null, castSubs: [], savedAid: null, lastAvTime: 0,
    castEngine: 'mpv', castMkv: null, castRecoveries: null, apAddon: null, receiverPlan: null, pendingReceiverOperation: null,
    ipcMain: { on: (ch, fn) => { if (ch === 'cast:load') handler = fn; } },
    cast: { capsFor: () => null, stop() {} }, dlna: { stop() {} }, stopDlnaPoll() {},
    deviceMemory: { profileFor: () => ({}), keyFor: () => null },
    castRecovery: { fresh: () => ({}) },
    isCasting: () => ['chromecast', 'dlna', 'airplay'].includes(ctx.castEngine),
    captureTracks() {}, mpvPos: () => 0, send() {},
    setEngine: (e) => { ctx.castEngine = e; },
    resolveChromecast: (_u, _caps, _a, _s, cb) => resolves.push(cb),
    castFailedLocal: (_w, _ch, msg) => { failures.push(msg); ctx.castEngine = 'mpv'; },
    doCastLoad: (host) => { loads.push(host); ctx.castEngine = 'chromecast'; }
  };
  vm.createContext(ctx);
  vm.runInContext(slice('  let castAttempt = 0;', '  function setCastable(') +
    slice("  ipcMain.on('cast:load'", '  function doCastLoad(') + '\nthis.beginCast = beginCast;', ctx);
  return { ctx, resolves, loads, failures, load: (host) => handler(null, { host }) };
}

test('re-picking a TV mid-resolve: the cancelled first resolve is silent, the second casts', () => {
  const h = harness();
  h.load('tv-a');
  h.load('tv-b');
  assert.equal(h.resolves.length, 2);
  h.resolves[0](null); // serveMkv for tv-b cancelled tv-a's preparation
  assert.deepEqual(h.failures, [], 'no false "can\'t be cast" for a superseded attempt');
  assert.equal(h.ctx.castEngine, 'pending', 'the second attempt still owns the engine');
  h.resolves[1]('http://mac/mkv/b', { isMkv: true });
  assert.deepEqual(h.loads, ['tv-b']);
});

test('a DLNA pick during the Chromecast wait: the late Chromecast resolve does not cast too', () => {
  const h = harness();
  h.load('tv-a');
  h.ctx.beginCast(); // dlna:load claims the engine
  h.ctx.castEngine = 'dlna';
  h.resolves[0]('http://mac/mkv/a', { isMkv: true });
  assert.deepEqual(h.loads, [], 'the superseded Chromecast resolve must not LOAD the first TV');
  assert.equal(h.ctx.castEngine, 'dlna');
});

test('a single cast:load still fails honestly when its own resolve fails', () => {
  const h = harness();
  h.load('tv-a');
  h.resolves[0](null);
  assert.equal(h.failures.length, 1);
});
