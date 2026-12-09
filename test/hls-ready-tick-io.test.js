'use strict';
// The live-HLS readiness tick runs every 250ms on the main process. While a receiver preparation waits
// for production to cover a resume position (the producer always starts at 0), the tick walked the
// segment directory twice and re-read and re-parsed the whole growing playlist on every tick, even when
// nothing had changed. These tests run the real ready()/tick source with a counting fs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const source = fs.readFileSync(path.join(__dirname, '../src/main/lanserver.js'), 'utf8');

function slice(from, to) {
  const a = source.indexOf(from), b = source.indexOf(to, a);
  assert.ok(a >= 0 && b > a, 'source marker missing: ' + from);
  return source.slice(a, b);
}

function fixture(startSec) {
  const counts = { walks: 0, reads: 0 };
  const file = { text: '#EXTM3U\n#EXT-X-TARGETDURATION:2\n', size: 0, mtimeMs: 1 };
  const setText = (text) => { file.text = text; file.size = Buffer.byteLength(text); file.mtimeMs++; };
  setText(file.text);
  let segs = 0, tickFn = null, succeeded = 0;
  const ctx = {
    myDir: '/hls', m3u8: '/hls/index.m3u8', timelineOrigin: 0, settled: false, hlsToken: 't', tok: 't', hlsSuspended: false,
    hlsStartedAt: Date.now(), firstSegmentMs: null, lastSegs: 0, lastProgressAt: Date.now(),
    opts: { receiverStartSec: () => startSec },
    countSegs: () => { counts.walks++; return segs; },
    safeStat: (f) => (f === '/hls/index.m3u8' ? { size: file.size, mtimeMs: file.mtimeMs } : null),
    finalizePlaylist: () => {},
    fs: { readFileSync: (f) => { assert.equal(f, '/hls/index.m3u8'); counts.reads++; return file.text; } },
    require: (name) => require(name.startsWith('./') ? path.join(__dirname, '../src/main', name) : name),
    setInterval: (fn) => { tickFn = fn; return 1; }, clearInterval: () => {},
    Date, succeed: () => { succeeded++; ctx.settled = true; }
  };
  vm.createContext(ctx);
  // Everything between the playlist watcher and launch(): ready() and whatever state it keeps.
  const ready = slice('        startHlsWatch(myDir);', '        // Spawn ffmpeg for a mode').replace('startHlsWatch(myDir);', '');
  const tick = slice('          const tick = setInterval(', '          ff.stderr.on(');
  vm.runInContext(ready + '\n(function () {\n' + tick + '\n})();\nthis.ready = ready;', ctx);
  const playlist = (n) => {
    let t = '#EXTM3U\n#EXT-X-TARGETDURATION:2\n';
    for (let i = 0; i < n; i++) t += '#EXTINF:2.000000,\nseg' + String(i).padStart(5, '0') + '.m4s\n';
    return t;
  };
  return { ctx, counts, tick: () => tickFn(), grow: (n) => { segs = n; setText(playlist(n)); }, succeeded: () => succeeded };
}

test('a waiting tick walks the segment directory once, not twice', () => {
  const f = fixture(3600);
  f.grow(10);
  for (let i = 0; i < 8; i++) f.tick();
  assert.equal(f.succeeded(), 0);
  assert.equal(f.counts.walks, 8);
});

test('an unchanged playlist is not re-read or re-parsed on every tick', () => {
  const f = fixture(3600);
  f.grow(10);
  for (let i = 0; i < 8; i++) f.tick();
  assert.equal(f.counts.reads, 1);
  f.grow(11); // production moved on: the playlist must be read again
  f.tick();
  assert.equal(f.counts.reads, 2);
  assert.equal(f.succeeded(), 0);
});

test('readiness still succeeds once production covers the resume position', () => {
  const f = fixture(20);
  f.grow(5); f.tick(); assert.equal(f.succeeded(), 0);
  f.grow(12); f.tick(); assert.equal(f.succeeded(), 0); // 24s < 20 + 3 * 2
  f.grow(13); f.tick(); assert.equal(f.succeeded(), 1); // 26s covers it
});

test('a change of requested position is re-checked against an unchanged playlist', () => {
  let start = 3600;
  const f = fixture(0);
  f.ctx.opts.receiverStartSec = () => start;
  f.grow(10); f.tick(); assert.equal(f.succeeded(), 0);
  start = 4; f.tick(); assert.equal(f.succeeded(), 1);
});

test('ready() without a count (the producer close path) still walks the directory itself', () => {
  const f = fixture(0);
  f.grow(3);
  assert.equal(f.ctx.ready(), true);
  assert.equal(f.counts.walks, 1);
});
