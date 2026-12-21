'use strict';
// "You stopped here" prefetch (opt-in setting, off by default).
//
// Measured 2026-12-18 (assessment-2026-12/TORRENT-START-TIMING-2026-12-18.md): a cold torrent start is
// ~2 s of metadata and ~7–9 s for the first 8 MiB piece while peer connections ramp up; nothing in the
// request strategy shortens it. The one lever is to start before the press. When the TV is offered a
// torrent film, torrent.prefetch() quietly fetches the file's first piece and the piece at the resume
// point. Resume then calls add() for the same torrent, which must ADOPT the prefetched one instead of
// cancelling it (add() always cancelled the active torrent before this).
//
// These run the real torrent.js over a stand-in webtorrent client (same harness shape as
// torrent-lifecycle.test.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { createRequire } = require('module');
const { EventEmitter } = require('events');
const filename = path.join(__dirname, '..', 'src/main/torrent.js');
const localRequire = createRequire(filename);
const source = fs.readFileSync(filename, 'utf8');

const PIECE = 4 * 1024 * 1024;
function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-prefetch-test-'));
  const clients = [], events = [], timers = new Map(); let seq = 0;
  class Client extends EventEmitter {
    constructor() { super(); this.torrents = []; clients.push(this); }
    add(src, opts, ready) {
      const tor = new EventEmitter();
      Object.assign(tor, { src, opts, name: 'Pack', infoHash: 'aaaa', downloaded: 0, numPeers: 3,
        pieceLength: PIECE, pieces: new Array(20), bitfield: { get: () => false }, downloadSpeed: 0, files: [],
        criticals: [], deselects: [], selects: [],
        critical(a, b) { tor.criticals.push([a, b]); }, deselect(a, b) { tor.deselects.push([a, b]); },
        select(a, b) { tor.selects.push([a, b]); },
        ready: () => ready(tor),
        destroy: (o, cb) => { tor.destroyed = true; if (cb) cb(); } });
      // Two episodes of 40 MiB: pieces 0–9 and 10–19.
      tor.files = ['E01.mkv', 'E02.mkv'].map((name, i) => ({ name, path: name, length: 10 * PIECE,
        offset: i * 10 * PIECE, _startPiece: i * 10, _endPiece: i * 10 + 9, selected: false,
        select() { this.selected = true; }, deselect() {} }));
      this.torrents.push(tor); return tor;
    }
    createServer() {
      const socket = new EventEmitter(); socket.listening = true;
      socket.listen = () => {}; socket.address = () => ({ port: 23456 });
      return { server: socket, opts: {}, wrapRequest() {}, close() {} };
    }
    destroy() { this.destroyed = true; }
  }
  const context = { module: { exports: {} }, Date, Buffer, process: { env: {} }, console: { log() {}, warn() {}, error() {} },
    require: (n) => n === 'electron' ? { app: { getPath: () => temp } } : localRequire(n),
    setTimeout: (fn, ms) => { timers.set(++seq, { fn, ms }); return seq; }, clearTimeout: (id) => timers.delete(id),
    setInterval: (fn, ms) => { timers.set(++seq, { fn, ms, interval: true }); return seq; }, clearInterval: (id) => timers.delete(id) };
  vm.runInNewContext(source, context, { filename });
  const torrent = context.module.exports((type, payload) => events.push({ type, payload }),
    { loadWebTorrent: async () => ({ default: Client }), diskFreeBytes: () => 100 * 1024 ** 3 });
  t.after(() => { torrent.teardown(); fs.rmSync(temp, { recursive: true, force: true }); });
  return { torrent, clients, events, timers };
}
const MAGNET = 'magnet:?xt=urn:btih:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA&dn=Pack';

// Measured on the LG (rc.21 checklist, 2026-12-21): with the head and resume pieces prefetched, Resume still took
// 24 s, 15 of them in the keyframe probe (lanserver keyframeProbeArgs). Before playing from a resume point the Mac
// asks ffprobe for the keyframe just before it: on a Matroska file that reads the index (Cues) at the end of the
// file, then the 12 s before the resume point. Neither was prefetched, so the probe waited on the swarm and was
// killed at 15 s. With those bytes present it takes under half a second. So the prefetch fetches them too.
test('an idle engine prefetches the first piece, the file index at the end and the probe window, quietly', async (t) => {
  const f = fixture(t);
  const started = await f.torrent.prefetch({ src: MAGNET, fileIndex: 1, positionSec: 600, durationSec: 1200 });
  assert.equal(started, true);
  const tor = f.clients[0].torrents[0];
  tor.ready();
  // E02 is pieces 10–19; 600 of 1200 s starts piece 15, so the probe's 12 s before it lie in piece 14 by a straight
  // time-to-bytes estimate. The bitrate varies, so a piece of margin each side (on the LG the probe read two pieces
  // past the estimate): 13–16. Its index is in the last piece, 19.
  const want = [[10, 10], [13, 13], [14, 14], [15, 15], [16, 16], [19, 19]];
  assert.deepEqual(tor.selects, want, 'webtorrent fetches only selected pieces: head, probe window and resume with margin, index');
  assert.deepEqual(tor.criticals, want, 'all marked urgent');
  assert.equal(tor.files[1].selected, false, 'the file itself is not selected, so nothing else downloads');
  assert.deepEqual(f.events, [], 'no picker, progress or error reaches the window');
});

test('a prefetch does nothing while a torrent is already active', async (t) => {
  const f = fixture(t);
  await f.torrent.add('magnet:?xt=urn:btih:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB');
  const started = await f.torrent.prefetch({ src: MAGNET, fileIndex: 0, positionSec: 100, durationSec: 1200 });
  assert.equal(started, false);
  assert.equal(f.clients[0].torrents.length, 1, 'the active torrent is left alone');
  assert.equal(f.clients[0].torrents[0].destroyed, undefined);
});

test('Resume adopts the prefetched torrent instead of adding it again', async (t) => {
  const f = fixture(t);
  await f.torrent.prefetch({ src: MAGNET, fileIndex: 1, positionSec: 600, durationSec: 1200 });
  const tor = f.clients[0].torrents[0];
  tor.ready();
  await f.torrent.add(MAGNET.replace('&dn=Pack', '&dn=Other+name')); // same info hash, different display name
  assert.equal(f.clients[0].torrents.length, 1, 'no second torrent');
  assert.equal(tor.destroyed, undefined, 'the prefetched torrent survives');
  const meta = f.events.filter((e) => e.type === 'torrent:metadata');
  assert.equal(meta.length, 1, 'the window gets the metadata it would have had from a fresh add');
  assert.equal(meta[0].payload.files.length, 2);
});

test('adoption before metadata arrives lets metadata through normally', async (t) => {
  const f = fixture(t);
  await f.torrent.prefetch({ src: MAGNET, fileIndex: 0, positionSec: 300, durationSec: 1200 });
  await f.torrent.add(MAGNET);
  const tor = f.clients[0].torrents[0];
  tor.ready();
  assert.equal(f.clients[0].torrents.length, 1);
  assert.equal(f.events.filter((e) => e.type === 'torrent:metadata').length, 1);
});

test('a different torrent replaces the prefetch', async (t) => {
  const f = fixture(t);
  await f.torrent.prefetch({ src: MAGNET, fileIndex: 0, positionSec: 300, durationSec: 1200 });
  const pre = f.clients[0].torrents[0];
  await f.torrent.add('magnet:?xt=urn:btih:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB');
  assert.equal(pre.destroyed, true, 'the prefetch is cancelled');
  assert.equal(f.clients[0].torrents.length, 2);
});

test('an untaken prefetch expires after ten minutes', async (t) => {
  const f = fixture(t);
  await f.torrent.prefetch({ src: MAGNET, fileIndex: 0, positionSec: 300, durationSec: 1200 });
  const pre = f.clients[0].torrents[0];
  pre.ready();
  const expiry = [...f.timers.values()].find((x) => x.ms === 10 * 60 * 1000);
  assert.ok(expiry, 'a ten-minute expiry is armed');
  expiry.fn();
  assert.equal(pre.destroyed, true);
  assert.deepEqual(f.events, [], 'expiring is silent too');
});

test('a prefetch that fails stays silent', async (t) => {
  const f = fixture(t);
  await f.torrent.prefetch({ src: MAGNET, fileIndex: 0, positionSec: 300, durationSec: 1200 });
  const pre = f.clients[0].torrents[0];
  pre.emit('error', new Error('boom'));
  const meta = [...f.timers.values()].find((x) => x.ms > 30000 && x.ms < 120000);
  if (meta) meta.fn(); // the metadata deadline, if it is still armed
  assert.deepEqual(f.events, [], 'no torrent:error for something the viewer never asked for');
  assert.equal(pre.destroyed, true);
});

test('turning the setting off drops a prefetch but never a torrent the viewer opened', async (t) => {
  const f = fixture(t);
  await f.torrent.prefetch({ src: MAGNET, fileIndex: 0, positionSec: 300, durationSec: 1200 });
  const pre = f.clients[0].torrents[0];
  f.torrent.dropPrefetch();
  assert.equal(pre.destroyed, true);
  await f.torrent.add('magnet:?xt=urn:btih:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB');
  const opened = f.clients[0].torrents[1];
  f.torrent.dropPrefetch();
  assert.equal(opened.destroyed, undefined, 'an ordinary torrent is untouched');
});
