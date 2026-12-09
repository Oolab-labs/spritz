'use strict';
// A far seek opens a new epoch (e2) while the receiver is still playing the current one (e1). If e2
// is cancelled or fails, e1 becomes current again (vod-epoch-failed-seek-keeps-current.test.js) —
// but before this fix open() had already SIGKILLed e1's ffmpeg the moment e2 was started, so the
// restored e1 came back 'stopped'. On an input that had not finished producing (slow or non-local),
// e1's playlist stopped growing and the TV ran out of segments after a seek that never happened.
// The playing epoch's run must be stopped only once its replacement is ready.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { EventEmitter } = require('events');
const { createEpochs } = require('../src/main/transport-epoch');
const source = fs.readFileSync(path.join(__dirname, '../src/main/lanserver.js'), 'utf8');

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-epoch-keeps-producing-'));
  const timers = new Map(); let tid = 0;
  const ready = new Set(); // directories whose playlist and 0.ts "exist"
  const procs = [];
  const spawn = () => {
    const p = new EventEmitter();
    p.stderr = new EventEmitter();
    p.killed = false;
    p.kill = () => { p.killed = true; };
    procs.push(p);
    return p;
  };
  const epochs = createEpochs({ spawn, ffmpeg: '/ffmpeg', root, namespace: 'tok',
    probeFirstPts: (f, cb) => { cb(0); return () => {}; } });
  const sess = { token: 'tok', input: '/film.mkv', dir: root, copyAudio: true, mediaId: 'film',
    lingering: new Map(), epochs };
  const ctx = { path, vod: sess, VOD_EPOCH_PLAYLIST: () => 'event', VOD_EPOCH_LINGER_MS: 20000,
    VOD_EPOCH_PLAYLIST_TIMEOUT: 30000, safeStat: (p) => ready.has(path.dirname(p)),
    setTimeout: (fn) => { timers.set(++tid, fn); return { unref() {}, id: tid }; },
    clearTimeout: (t) => { if (t) timers.delete(t.id); } };
  vm.createContext(ctx);
  const open = source.slice(source.indexOf('  function openEpochAt('), source.indexOf('  // How far an epoch has produced'));
  vm.runInContext(open + '\nthis.open = openEpochAt;', ctx);
  return { root, timers, ready, epochs, procs, sess, open: (start, cb) => ctx.open(sess, start, cb),
    done: () => { epochs.close(); fs.rmSync(root, { recursive: true, force: true }); } };
}

function playingE1(f) {
  let e1 = null;
  f.open(0, (e) => { e1 = e; });
  f.ready.add(f.epochs.current().dir);
  for (const fn of [...f.timers.values()]) fn(); // next poll finds the playlist and 0.ts
  assert.ok(e1, 'the first epoch became ready');
  f.timers.clear();
  return e1;
}

test('a cancelled far seek leaves the playing epoch\'s ffmpeg producing', () => {
  const f = fixture();
  try {
    const e1 = playingE1(f);
    const cancel = f.open(5000, () => {});
    assert.equal(f.procs[0].killed, false, 'starting the new epoch did not kill the one the TV plays');
    cancel();
    assert.equal(f.procs[0].killed, false);
    const cur = f.epochs.current();
    assert.equal(cur.id, e1.id);
    assert.equal(cur.state, 'producing', 'restored as still producing, not stopped');
    assert.equal(cur.running, true);
    assert.equal(f.epochs.active(), true, 'the producer is still active');
  } finally { f.done(); }
});

test('a far seek whose run fails leaves the playing epoch\'s ffmpeg producing', () => {
  const f = fixture();
  try {
    const e1 = playingE1(f);
    f.open(5000, () => {});
    f.epochs.stop(f.epochs.current().id); // the new run ended without ever writing a playlist
    for (const fn of [...f.timers.values()]) fn();
    assert.equal(f.procs[0].killed, false);
    assert.equal(f.epochs.current().id, e1.id);
    assert.equal(f.epochs.current().state, 'producing');
    assert.equal(f.epochs.active(), true);
  } finally { f.done(); }
});

test('the playing epoch\'s run is stopped once the new epoch is ready', () => {
  const f = fixture();
  try {
    const e1 = playingE1(f);
    let e2 = null;
    f.open(5000, (e) => { e2 = e; });
    assert.equal(f.procs[0].killed, false);
    f.ready.add(f.epochs.current().dir);
    for (const fn of [...f.timers.values()]) fn();
    assert.ok(e2);
    assert.equal(f.procs[0].killed, true, 'the replaced run is no longer needed');
    assert.equal(f.procs[1].killed, false, 'the new run keeps going');
    assert.equal(f.epochs.get(e1.id).state, 'superseded');
    assert.equal(f.epochs.get(e1.id).running, false);
    assert.equal(f.epochs.active(), true);
  } finally { f.done(); }
});

test('a playing run that finishes while a seek is pending is restored as done', () => {
  const f = fixture();
  try {
    const e1 = playingE1(f);
    const cancel = f.open(5000, () => {});
    f.procs[0].emit('close', 0); // e1 reached the end of the film while e2 was starting
    assert.equal(f.epochs.get(e1.id).state, 'superseded', 'still superseded while e2 is current');
    cancel();
    assert.equal(f.epochs.current().id, e1.id);
    assert.equal(f.epochs.current().state, 'done');
  } finally { f.done(); }
});
