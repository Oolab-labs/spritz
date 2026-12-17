'use strict';

// An audio-language (or burn-in) change during a Chromecast MKV cast is itself a re-cast, and the new
// choice was only written to castMkv once serveMkv called back — after the probe, seconds on a torrent.
// A seek in that window re-cast with castMkv.audioTrack, i.e. the OLD language; its serveMkv cancelled the
// pending one (cb(null)), and the TV kept the previous audio while the menu briefly showed the new one and
// then reverted. A re-cast that means "keep the current audio/burn" must keep the one last asked for.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };
const code = slice('  function recastMkv(', '  // Re-establish a cast whose stream died') +
  slice('  let seekTimer = null, seekTarget = 0;', "  ipcMain.on('cast:stop'") +
  slice("  ipcMain.on('cast:selectTrack'", '  // ---- torrent ----');

function harness() {
  const serves = [];   // every serveMkv request: { opts, cb }
  const handlers = {};
  const ctx = {
    castMkv: { host: 'tv', input: '/film.mkv', audioTrack: 0, burnSub: null, caps: {}, subDelay: 0, menuSubs: [], subPick: -1 },
    castEngine: 'chromecast', loadGen: 1, externalSubs: [], lastCastTitle: 'Film', lastIdleReason: null,
    seekHold: require('../src/main/cast-seek-hold').createSeekHold(), lastCastPos: 600, lastAvTime: 600,
    subGuard: { begin() {}, end() {}, supersede() {} },
    // A newer preparation cancels the pending one, which then calls back with no URL (cancelMkvPreparation).
    lan: {
      serveMkv: (_i, opts, cb) => { const p = serves.find((s) => !s.done); if (p) { p.done = true; p.cb(null); } serves.push({ opts, cb }); },
      castMime: () => 'video/mp4'
    },
    cast: { connectedHost: () => 'tv', load: (_h, _m, cb) => cb(null), setTrack() {}, seek() {} },
    send() {}, resumeLocalFromChromecast() {},
    setTimeout: (fn) => { fn(); return 1; }, clearTimeout() {},
    ipcMain: { on: (ch, fn) => { handlers[ch] = fn; } }
  };
  vm.createContext(ctx); vm.runInContext(code, ctx);
  const commit = () => { const s = serves[serves.length - 1]; s.done = true; s.cb('http://mac/mkv/x', [], [], s.opts.audioTrack, 5981, []); };
  return { ctx, serves, handlers, commit };
}

test('a seek made while an audio-language re-cast is still preparing keeps the new language', () => {
  const h = harness();
  h.handlers['cast:setSourceAudio'](null, { idx: 2 });
  h.handlers['cast:seek'](null, { t: 1200 });
  const last = h.serves[h.serves.length - 1];
  assert.equal(last.opts.startSec, 1200);
  assert.equal(last.opts.audioTrack, 2, 'the seek re-cast must carry the audio language just chosen');
  h.commit();
  assert.equal(h.ctx.castMkv.audioTrack, 2);
});

test('a seek made while a burn-in re-cast is still preparing keeps the burn-in', () => {
  const h = harness();
  h.handlers['cast:setBurnSub'](null, { subIdx: 3 });
  h.handlers['cast:seek'](null, { t: 1200 });
  assert.equal(h.serves[h.serves.length - 1].opts.burnSub, 3);
});

test('a subtitle picked on the TV remote mid-re-cast keeps the new audio language', () => {
  const h = harness();
  h.handlers['cast:setSourceAudio'](null, { idx: 1 });
  h.handlers['cast:selectTrack'](null, { kind: 'subs', id: 1000 });
  assert.equal(h.serves[h.serves.length - 1].opts.audioTrack, 1);
});

test('audio then burn-in, both before either commits, keeps both', () => {
  const h = harness();
  h.handlers['cast:setSourceAudio'](null, { idx: 2 });
  h.handlers['cast:setBurnSub'](null, { subIdx: 3 });
  const last = h.serves[h.serves.length - 1].opts;
  assert.equal(last.audioTrack, 2); assert.equal(last.burnSub, 3);
});

test('after a re-cast commits, a seek uses what the stream resolved to', () => {
  const h = harness();
  h.handlers['cast:setSourceAudio'](null, { idx: 2 });
  h.commit();
  h.ctx.castMkv.audioTrack = 1; // e.g. serveMkv resolved the pick to a different index
  h.handlers['cast:seek'](null, { t: 1200 });
  assert.equal(h.serves[h.serves.length - 1].opts.audioTrack, 1);
});
