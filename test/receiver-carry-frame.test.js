'use strict';
// "You stopped here": the frame from that spot (mockup next/tv-next.html `carryon`). For a local file the Mac grabs one
// small JPEG there and sends it inside the offer, so the TV fetches nothing. A torrent, a slow disk or a failed grab
// sends no frame, and the card shows without one.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { EventEmitter } = require('events');
const proto = require('../src/main/receiver-protocol');
const F = require('../src/main/carry-frame');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

function fakeSpawn(chunks, code = 0) {
  const calls = [];
  const spawn = (bin, args) => {
    calls.push(args);
    const ff = new EventEmitter(); ff.stdout = new EventEmitter(); ff.kill = () => {};
    setImmediate(() => { for (const c of chunks) ff.stdout.emit('data', c); ff.emit('close', code); });
    return ff;
  };
  return { spawn, calls };
}
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);

test('grabs one frame at the spot, 360 wide, as a JPEG data URL', async () => {
  const f = fakeSpawn([JPEG]);
  const url = await F.grab('/films/F.mkv', 2530.4, { spawn: f.spawn, ffmpeg: 'ff' });
  assert.equal(url, 'data:image/jpeg;base64,' + JPEG.toString('base64'));
  const at = f.calls[0].indexOf('-ss'); // after what says how to read the film gently (test/carry-frame-gentle.test.js)
  assert.deepEqual(f.calls[0].slice(at, at + 4), ['-ss', '2530', '-i', '/films/F.mkv']);
  assert.ok(f.calls[0].includes('scale=360:-2'));
});

test('no frame from a failed grab, something that is not a JPEG, or one too large', async () => {
  assert.equal(await F.grab('/f.mkv', 10, { spawn: fakeSpawn([JPEG], 1).spawn, ffmpeg: 'ff' }), null);
  assert.equal(await F.grab('/f.mkv', 10, { spawn: fakeSpawn([Buffer.from('nope')]).spawn, ffmpeg: 'ff' }), null);
  assert.equal(await F.grab('/f.mkv', 10, { spawn: fakeSpawn([Buffer.alloc(F.MAX_BYTES + 1, 0xff)]).spawn, ffmpeg: 'ff' }), null);
  assert.equal(await F.grab('relative.mkv', 10, { spawn: fakeSpawn([JPEG]).spawn, ffmpeg: 'ff' }), null, 'local absolute paths only');
});

test('the same spot is grabbed once', async () => {
  const f = fakeSpawn([JPEG]);
  const cache = F.createCache(4);
  const a = await cache.frame('/f.mkv', 100.2, { spawn: f.spawn, ffmpeg: 'ff' });
  const b = await cache.frame('/f.mkv', 100.4, { spawn: f.spawn, ffmpeg: 'ff' });
  assert.equal(a, b); assert.equal(f.calls.length, 1);
});

test('the offer may carry a frame: a JPEG data URL, and small', () => {
  const ok = (frame) => proto.parse(proto.serialize(proto.lastwatched('sid', { title: 'F', positionSec: 1, durationSec: 2, at: 5, frame }))).ok;
  assert.equal(ok('data:image/jpeg;base64,' + JPEG.toString('base64')), true);
  assert.equal(ok(undefined), true, 'no frame is fine');
  assert.equal(ok('http://192.168.1.2/x.jpg'), false, 'never a link to fetch');
  assert.equal(ok('data:image/jpeg;base64,' + 'A'.repeat(F.MAX_BYTES * 2)), false);
  assert.equal('frame' in proto.lastwatched('sid', { title: 'F', positionSec: 1, durationSec: 2, at: 5 }), false);
});

// Which offers get a frame (local, present, answered in time) is receiver-last.choose(): receiver-carry-next.test.js. That main
// grabs it with its own ffmpeg: continue-watching-mac.test.js.

test('the TV shows a frame only from a JPEG data URL (on its tile: tv-home.test.js)', () => {
  const html = read('webos-receiver/index.html');
  assert.match(html, /\/\^data:image\\\/jpeg;base64,\[A-Za-z0-9\+\/=\]\+\$\/\.test\(f\)/);
});
