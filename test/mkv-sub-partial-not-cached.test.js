'use strict';
// Sweep 2026-12-14 (SWEEP-partial-output-2026-12-14.md): a subtitle extraction stopped at its 12 s budget
// on a torrent is trimmed and served — some cues beat none — but it was ALSO stored in subCache as the
// track. Every later request for that track in the same cast (turning it off and on, a receiver re-fetch)
// got the same few minutes of cues, even once the torrent had the rest. A partial track is served but
// not kept as the track; a later request extracts again. A complete one is still cached.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm'), { EventEmitter } = require('events');
const { native } = require('./helpers/host-path');
const source = fs.readFileSync(path.join(__dirname, '../src/main/lanserver.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };
const CUES = 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nfirst\n\n00:00:05.000 --> 00:00:0';
// Where the server writes track v<n>: it joins remuxRoot, 'subs' and the name with the path module of the computer it runs on.
const VTT = (n) => native('/tmp/test/subs/v' + n + '.vtt');

function fixture() {
  const spawned = [], served = [], queued = [];
  let n = 0;
  const mk = () => { const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.exitCode = null; c.kill = () => {}; return c; };
  const files = {};
  const ctx = {
    mkvEntry: { token: 't', subs: [{ name: 's', kind: 'embedded', ref: 0 }], subCache: {}, subActive: 's', input: '/film', startSec: 0, origin: 0, subDelay: 0 },
    mkvSubProcs: [], path, remuxRoot: '/tmp/test', newToken: () => 'v' + (++n), clog() {}, Date,
    fs: { mkdirSync() {}, unlinkSync: (f) => { delete files[f]; }, readFileSync: (f) => files[f] || '', writeFileSync: (f, d) => { files[f] = d; } },
    safeStat: (f) => (f in files ? { size: files[f].length } : null), shiftVtt() {}, subInput: (f) => ['-sub_charenc', 'UTF-8', '-i', f],
    subSeekArgs: () => [], FFMPEG: 'ffmpeg', SUB_BUDGET_MS: 12000, SUB_GRACE_MS: 1000,
    trimToCompleteCues: (s) => s.slice(0, s.lastIndexOf('\n\n') + 2), coverageEnd: () => 3,
    spawn: () => { const c = mk(); spawned.push(c); return c; },
    setTimeout: () => 0, clearTimeout() {}, serveFile: (_q, _r, f) => served.push(f), serveSubStub: () => served.push('stub'),
    subRunning: false, subQueue: [], enqueueSub: (job) => { queued.push(job); return true; },
  };
  vm.createContext(ctx);
  vm.runInContext(slice('  function serveMkvSub(', '  // A valid, cueless WebVTT.'), ctx);
  vm.runInContext(slice('  // A track cut off at its deadline', '  function serveMkvStream('), ctx);
  const request = () => {
    const req = new EventEmitter(); req.destroyed = false; req.method = 'GET';
    const res = new EventEmitter(); Object.assign(res, { writableEnded: false, writeHead() {}, end() {} });
    ctx.serveMkvSub(req, res, 't', 's.vtt');
    const job = queued.shift(); if (job) job(() => {});
  };
  const finish = (code) => { const out = VTT(n); files[out] = CUES; spawned[spawned.length - 1].emit('close', code); };
  return { ctx, spawned, served, request, finish };
}

test('a deadline-cut track is served, but the next request extracts again', () => {
  const f = fixture();
  f.request(); f.finish(255);
  assert.deepEqual(f.served, [VTT(1)], 'the partial is still served to the request that waited for it');
  f.request();
  assert.equal(f.spawned.length, 2, 'the partial was handed out again as the whole track');
});

test('a complete track is still cached for the rest of the cast', () => {
  const f = fixture();
  f.request(); f.finish(0);
  f.request();
  assert.equal(f.spawned.length, 1);
  assert.deepEqual(f.served, [VTT(1), VTT(1)]);
});

test('a retry that gets nothing serves the earlier partial instead of failing', () => {
  const f = fixture();
  f.request(); f.finish(255);
  f.request();
  f.spawned[1].emit('close', null); // killed at the deadline, nothing written
  assert.deepEqual(f.served, [VTT(1), VTT(1)]);
});
