'use strict';

// The picture of where you stopped, for the TV's home screen, was cut out of the film at full tilt: every processor core,
// normal priority, and as many at once as there were films to show. One frame of a 4K film cost about 8 s of processor
// time, while the Mac may be playing a film from that very disk or converting one for a TV.
//
// Now the maker runs behind everything else: low priority, two threads, the video decoded by the graphics hardware where
// there is some (measured for one 4K frame: 8.3 s of processor time before, 0.5 s after, in the same second of clock
// time), and one picture at a time for all TVs together.
//
// The real carry-frame.js. Stand-in ffmpeg processes to see what is asked of them and when; the real ffmpeg, where this
// computer has one, to see that a picture still comes out.

const os = require('os');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { execFileSync, spawn: realSpawn } = require('child_process');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const F = require('../src/main/carry-frame');
const { tool } = require('./helpers/ffmpeg');

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
const tick = () => new Promise((r) => setImmediate(r));

// ffmpeg processes that finish only when told to: finish(i) lets the i-th one hand over its picture and exit.
function heldSpawn() {
  const started = [];
  const spawn = (bin, args) => {
    const child = new EventEmitter(); child.stdout = new EventEmitter(); child.kill = () => {}; child.pid = 4000 + started.length;
    started.push({ args, child });
    return child;
  };
  const finish = (i) => { started[i].child.stdout.emit('data', JPEG); started[i].child.emit('close', 0); };
  return { spawn, started, finish };
}

test('the picture maker runs behind everything else: low priority, two threads, hardware decoding', async () => {
  const h = heldSpawn(), lowered = [];
  const p = F.grab('/films/F.mkv', 2530.4, { spawn: h.spawn, ffmpeg: 'ff', setPriority: (pid, n) => lowered.push([pid, n]) });
  const args = h.started[0].args;
  assert.equal(args[args.indexOf('-threads') + 1], '2', 'two threads, not every core');
  assert.ok(args.indexOf('-threads') < args.indexOf('-i') && args.indexOf('-hwaccel') < args.indexOf('-i'), 'both are about reading the film, so they come before it');
  assert.equal(args[args.indexOf('-hwaccel') + 1], process.platform === 'darwin' ? 'videotoolbox' : 'auto');
  assert.deepEqual(lowered, [[4000, 10]], 'its priority is lowered as soon as it starts');
  h.finish(0);
  assert.equal(await p, 'data:image/jpeg;base64,' + JPEG.toString('base64'));
});

test('a computer that will not lower the priority still gets its picture', async () => {
  const h = heldSpawn();
  const p = F.grab('/films/F.mkv', 10, { spawn: h.spawn, ffmpeg: 'ff', setPriority: () => { throw new Error('not permitted'); } });
  h.finish(0);
  assert.equal(await p, 'data:image/jpeg;base64,' + JPEG.toString('base64'));
});

test('pictures are made one at a time, in the order they were asked for', async () => {
  const h = heldSpawn(), cache = F.createCache(8), opts = { spawn: h.spawn, ffmpeg: 'ff', setPriority() {} };
  const a = cache.frame('/films/A.mkv', 100, opts), b = cache.frame('/films/B.mkv', 200, opts), c = cache.frame('/films/C.mkv', 300, opts);
  await tick();
  assert.equal(h.started.length, 1, 'three asked for, one running');
  assert.ok(h.started[0].args.includes('/films/A.mkv'));
  h.finish(0); await a; await tick();
  assert.equal(h.started.length, 2); assert.ok(h.started[1].args.includes('/films/B.mkv'));
  h.finish(1); await b; await tick();
  assert.equal(h.started.length, 3); assert.ok(h.started[2].args.includes('/films/C.mkv'));
  h.finish(2);
  assert.equal(await c, 'data:image/jpeg;base64,' + JPEG.toString('base64'));
});

test('a picture that fails does not hold up the next one', async () => {
  const h = heldSpawn(), cache = F.createCache(8), opts = { spawn: h.spawn, ffmpeg: 'ff', setPriority() {} };
  const a = cache.frame('/films/A.mkv', 100, opts), b = cache.frame('/films/B.mkv', 200, opts);
  await tick(); h.started[0].child.emit('close', 1);
  assert.equal(await a, null); await tick();
  assert.equal(h.started.length, 2, 'the next one starts');
  h.finish(1);
  assert.equal(await b, 'data:image/jpeg;base64,' + JPEG.toString('base64'));
});

const FFMPEG = tool('ffmpeg');
test('with the real ffmpeg, a picture still comes out', { skip: FFMPEG ? false : 'ffmpeg not installed', timeout: 60000 }, async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-gentle-')), film = path.join(work, 'film.mkv');
  execFileSync(FFMPEG, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25:duration=20', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', film]);
  const url = await F.grab(film, 12, { spawn: realSpawn, ffmpeg: FFMPEG });
  fs.rmSync(work, { recursive: true, force: true });
  assert.ok(F.valid(url), 'a small JPEG, as the TV expects it');
  const jpeg = Buffer.from(url.split(',')[1], 'base64');
  assert.deepEqual([jpeg[0], jpeg[1]], [0xff, 0xd8]);
});
