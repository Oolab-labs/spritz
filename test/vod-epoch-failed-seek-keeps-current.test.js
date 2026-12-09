'use strict';
// A far seek opens a new epoch (e2) while the receiver is still playing the current one (e1). When
// e2 is cancelled (the user seeks again before e2 is ready) or fails (ffmpeg exits, playlist
// timeout), the receiver never left e1. Observed in code before the fix: open() made e2 current and
// openEpochAt armed e1's 20s retire timer at once; e2's failure retired e2 and left currentId null,
// so e1's directory was deleted under the TV 20s later and the next seek, seeing no current epoch,
// sent a raw logical position to an epoch-local clock.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { EventEmitter } = require('events');
const { createEpochs } = require('../src/main/transport-epoch');
const source = fs.readFileSync(path.join(__dirname, '../src/main/lanserver.js'), 'utf8');

function fakeProc() {
  const p = new EventEmitter();
  p.stderr = new EventEmitter();
  p.killed = false;
  p.kill = () => { p.killed = true; };
  return p;
}

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-epoch-supersede-'));
  const timers = new Map(); let tid = 0;
  const ready = new Set(); // directories whose playlist and 0.ts "exist"
  const epochs = createEpochs({ spawn: () => fakeProc(), ffmpeg: '/ffmpeg', root, namespace: 'tok',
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
  return { root, timers, ready, epochs, sess, open: (start, cb) => ctx.open(sess, start, cb) };
}

function playingE1(f) {
  let e1 = null;
  f.open(0, (e) => { e1 = e; });
  assert.equal(e1, null);
  f.ready.add(f.epochs.current().dir);
  for (const fn of [...f.timers.values()]) fn(); // next poll finds the playlist and 0.ts
  assert.ok(e1, 'the first epoch became ready');
  f.timers.clear();
  return e1;
}

test('a cancelled far seek leaves the playing epoch current and does not schedule its deletion', () => {
  const f = fixture();
  try {
    const e1 = playingE1(f);
    const results = [];
    const cancel = f.open(5000, (e) => results.push(e));
    assert.notEqual(f.epochs.current().id, e1.id, 'the new epoch is being prepared');
    cancel(); // a second seek supersedes this one before its playlist exists
    assert.deepEqual(results, [null]);
    assert.equal(f.epochs.current() && f.epochs.current().id, e1.id, 'the epoch the TV plays is current again');
    assert.equal(f.sess.lingering.has(e1.id), false, 'no retire timer for the epoch the TV plays');
    for (const fn of [...f.timers.values()]) fn();
    assert.ok(f.epochs.get(e1.id), 'the playing epoch still exists');
    assert.ok(fs.existsSync(e1.dir), 'its files are still on disk');
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});

test('a far seek whose run fails leaves the playing epoch current', () => {
  const f = fixture();
  try {
    const e1 = playingE1(f);
    const results = [];
    f.open(5000, (e) => results.push(e));
    const e2 = f.epochs.current();
    f.epochs.stop(e2.id); // the run ended without ever writing a playlist
    for (const fn of [...f.timers.values()]) fn();
    assert.deepEqual(results, [null]);
    assert.equal(f.epochs.current() && f.epochs.current().id, e1.id);
    assert.equal(f.sess.lingering.has(e1.id), false);
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});

test('a far seek that succeeds still retires the epoch it replaced after the linger', () => {
  const f = fixture();
  try {
    const e1 = playingE1(f);
    let e2 = null;
    f.open(5000, (e) => { e2 = e; });
    f.ready.add(f.epochs.current().dir);
    for (const fn of [...f.timers.values()]) fn();
    assert.ok(e2);
    assert.equal(f.epochs.current().id, e2.id);
    assert.equal(f.sess.lingering.has(e1.id), true, 'the replaced epoch lingers');
    for (const fn of [...f.timers.values()]) fn();
    assert.equal(f.epochs.get(e1.id), undefined, 'and then goes');
    assert.equal(f.epochs.current().id, e2.id);
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});
