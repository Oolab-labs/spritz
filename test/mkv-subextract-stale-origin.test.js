'use strict';
// A subtitle extraction cuts its cues from the stream origin current when it STARTED. If the stream
// restarts at a new origin while it runs (resolveOrigin drops the subCache), the finished .vtt must not
// be stored into the new map: every later fetch of that track would get cues timed for the old origin.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm'), { EventEmitter } = require('events');
const { native } = require('./helpers/host-path');
const source = fs.readFileSync(path.join(__dirname, '../src/main/lanserver.js'), 'utf8');
const slice = (from, to) => source.slice(source.indexOf(from), source.indexOf(to));
// The track's file: remuxRoot, 'subs' and the token, joined by the path module of the computer the server runs on.
const VTT = native('/tmp/test/subs/old-origin.vtt');

function fixture(kind) {
  const children = { ffmpeg: [], ffprobe: [] };
  const mk = () => { const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.exitCode = null; c.kill = () => {}; return c; };
  let done = 0, writes = 0;
  const served = [], unlinked = [];
  const req = new EventEmitter(); req.destroyed = false;
  const res = new EventEmitter(); Object.assign(res, { writableEnded: false, writeHead: () => writes++, end() {} });
  const sub = kind === 'external' ? { name: 's', kind: 'external', ref: '/film.srt' } : { name: 's', kind: 'embedded', ref: 0 };
  const ctx = {
    mkvEntry: { token: 't', subs: [sub], subCache: {}, input: '/film', startSec: 100, origin: 98, originAt: 100, subDelay: 0 },
    mkvSubProcs: [], path, remuxRoot: '/tmp/test', newToken: () => 'old-origin', clog() {}, Date,
    fs: { mkdirSync() {}, unlinkSync: f => unlinked.push(f), unlink: (f, cb) => { unlinked.push(f); cb && cb(); } },
    safeStat: () => ({ size: 20 }), shiftVtt() {}, subInput: (f) => ['-sub_charenc', 'UTF-8', '-i', f],
    subSeekArgs: o => ['-ss', String(o)], keyframeProbeArgs: () => [], originFromProbe: () => 196,
    FFMPEG: 'ffmpeg', FFPROBE: 'ffprobe', SUB_BUDGET_MS: 60000, SUB_GRACE_MS: 1000,
    spawn: bin => { const c = mk(); children[bin].push(c); return c; },
    setTimeout: () => 0, clearTimeout() {}, serveFile: (_q, _r, f) => served.push(f),
  };
  vm.createContext(ctx);
  vm.runInContext(slice('  function resolveOrigin(', '  // serveMkv(input, opts, cb)'), ctx);
  vm.runInContext(slice('  function runSubExtract(', '  function serveMkvStream('), ctx);
  ctx.runSubExtract(req, res, 't', 's.vtt', () => done++);
  return { ctx, children, served, unlinked, counts: () => ({ done, writes }) };
}

test('extraction finishing after the origin moved does not publish old-origin cues into the new map', () => {
  const f = fixture('embedded');
  const extract = f.children.ffmpeg[0];
  // The stream restarts at 200s while the extraction (cut from 98s) is still running.
  f.ctx.resolveOrigin(f.ctx.mkvEntry, 200, () => {});
  f.children.ffprobe[0].emit('close', 0);
  assert.equal(f.ctx.mkvEntry.origin, 196);
  extract.emit('close', 0);
  assert.equal(f.ctx.mkvEntry.subCache.s, undefined, 'stale .vtt was stored under the new origin');
  assert.ok(f.unlinked.includes(VTT), 'stale .vtt left on disk');
  assert.deepEqual(f.served, []);
  assert.equal(f.counts().done, 1);
});

test('extraction whose origin is unchanged still publishes and serves', () => {
  const f = fixture('embedded');
  f.children.ffmpeg[0].emit('close', 0);
  assert.equal(f.ctx.mkvEntry.subCache.s, VTT);
  assert.deepEqual(f.served, [VTT]);
});

// A subtitle file used to be handed over whole, at film times, so the origin did not matter to it. It is timed from the
// origin now (test/cast-added-subtitle-timing.test.js), so one converted for the old origin is as stale as a track's.
test('a subtitle file converted for the old origin is not published after an origin change either', () => {
  const f = fixture('external');
  f.ctx.resolveOrigin(f.ctx.mkvEntry, 200, () => {});
  f.children.ffprobe[0].emit('close', 0);
  f.children.ffmpeg[0].emit('close', 0);
  assert.equal(f.ctx.mkvEntry.subCache.s, undefined, 'stale .vtt was stored under the new origin');
  assert.ok(f.unlinked.includes(VTT), 'stale .vtt left on disk');
  assert.deepEqual(f.served, []);
});
