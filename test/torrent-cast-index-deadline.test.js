'use strict';

// The moov lookup before a cast had no overall limit. findMoov walks the box chain one header at a
// time, each header read waiting up to HEADER_READ_TIMEOUT (30 s) for its piece, up to MAX_BOXES
// reads, and only then did the INDEX_TIMEOUT (90 s) fetch start its own, fresh clock. Casting a
// still-downloading MP4 over a slow swarm could therefore hold the TV on its idle screen for many
// minutes instead of "casting anyway" after 90 s. The lookup and the fetch now share one deadline,
// INDEX_TIMEOUT measured from the moment the wait starts.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { createRequire } = require('module');
const { EventEmitter } = require('events');
const filename = path.join(process.env.SPRITZ_TEST_APP_ROOT || path.join(__dirname, '..'), 'src/main/torrent.js');
const localRequire = createRequire(filename);
const source = fs.readFileSync(filename, 'utf8');

const PIECE = 4194304, PIECES = 10, LENGTH = PIECES * PIECE;
const MOOV_SIZE = 1048576, MOOV_AT = LENGTH - MOOV_SIZE;
// ftyp | six piece-sized free boxes | mdat | moov: every header after ftyp sits in a different piece,
// so on a cold swarm each one is a separate slow read.
const BOXES = [[0, 32, 'ftyp']];
for (let i = 0; i < 6; i++) BOXES.push([32 + i * PIECE, PIECE, 'free']);
BOXES.push([32 + 6 * PIECE, MOOV_AT - (32 + 6 * PIECE), 'mdat'], [MOOV_AT, MOOV_SIZE, 'moov']);

function fileBytes(start, end) {
  const out = Buffer.alloc(end - start + 1);
  for (const [at, size, type] of BOXES) {
    if (at < start || at + 8 > end + 1) continue;
    out.writeUInt32BE(size, at - start); out.write(type, at - start + 4);
  }
  return out;
}

function fixture(t, onHeaderRead) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-torrent-test-'));
  const clients = [], events = [], timers = new Map(); let seq = 0, now = 1000;
  const have = new Set();
  const streams = [], selects = [];
  class Client extends EventEmitter {
    constructor() { super(); this.torrents = []; clients.push(this); }
    add(src, opts, ready) {
      const tor = new EventEmitter();
      Object.assign(tor, { src, opts, name: src, infoHash: 'hash', downloaded: 0, numPeers: 1,
        pieceLength: PIECE, bitfield: { get: (p) => have.has(p) }, downloadSpeed: 0, files: [],
        critical() {}, select: (...a) => selects.push(a), ready: () => ready(tor),
        destroy: (o, cb) => { tor.destroyed = true; tor.retire = cb; } });
      const file = { name: 'Movie.mp4', path: 'Movie.mp4', length: LENGTH, offset: 0, _startPiece: 0, _endPiece: PIECES - 1,
        select() {}, deselect() {},
        createReadStream: ({ start, end }) => {
          const s = new EventEmitter(); s.opts = { start, end };
          s.resume = () => { s.flowing = true; return s; };
          s.destroy = () => { if (s.destroyed) return; s.destroyed = true; s.emit('close'); };
          streams.push(s);
          // Box-header reads (16 bytes) complete at once; anything bigger waits on the swarm.
          if (end - start + 1 <= 16 && (!onHeaderRead || onHeaderRead(start) !== 'hang')) queueMicrotask(() => { s.emit('data', fileBytes(start, end)); s.emit('end'); s.emit('close'); });
          return s;
        } };
      tor.files = [file];
      this.torrents.push(tor); return tor;
    }
    createServer() {
      const socket = new EventEmitter(); socket.listening = true;
      socket.listen = () => {}; socket.address = () => ({ port: 23456 });
      const server = { server: socket, opts: {}, wrapRequest() {}, close: () => {} };
      this.server = server; return server;
    }
    destroy() {}
  }
  const clock = { now: () => now };
  const context = { module: { exports: {} }, Date: clock, Buffer, process: { env: {} }, console: { log() {}, warn() {}, error() {} },
    require: (n) => n === 'electron' ? { app: { getPath: () => temp } } : localRequire(n),
    queueMicrotask,
    setTimeout: (fn, ms) => { timers.set(++seq, { fn, ms }); return seq; }, clearTimeout: (id) => timers.delete(id),
    setInterval: (fn, ms) => { timers.set(++seq, { fn, ms, interval: true }); return seq; }, clearInterval: (id) => timers.delete(id) };
  vm.runInNewContext(source, context, { filename });
  const torrent = context.module.exports((type, payload) => events.push({ type, payload }),
    { loadWebTorrent: async () => ({ default: Client }), diskFreeBytes: () => 1e12 });
  t.after(() => { torrent.teardown(); fs.rmSync(temp, { recursive: true, force: true }); });
  return { torrent, clients, events, timers, have, streams, selects, advance: (ms) => { now += ms; } };
}

const settle = () => new Promise((r) => setImmediate(r));
const INDEX_TIMEOUT = 90000;

async function startCast(t, onHeaderRead) {
  let casting = false;
  const f = fixture(t, (at) => casting ? onHeaderRead(f, at) : undefined);
  await f.torrent.add('A');
  f.clients[0].torrents[0].ready(); f.torrent.selectFile(0);
  const before = new Set(f.timers.keys());
  let calls = 0; casting = true;
  f.torrent.ensureIndexForCast(() => calls++);
  for (let i = 0; i < 20; i++) await settle();
  return { f, calls: () => calls, newTimers: () => [...f.timers].filter(([id]) => !before.has(id)) };
}

test('slow header reads count against the index deadline instead of delaying the fetch clock', async (t) => {
  // Each header takes 29 s to arrive — under the per-read limit, so no single read times out.
  const { f, calls, newTimers } = await startCast(t, (fx) => { fx.advance(29000); });
  assert.equal(calls(), 1, 'the cast proceeds once INDEX_TIMEOUT has passed since the wait began, without another full fetch wait');
  assert.deepEqual(newTimers().map(([, v]) => v.ms), [], 'no index poll or read is left running');
  assert.ok(!f.streams.some((s) => s.opts.start === MOOV_AT && s.opts.end > MOOV_AT + 15), 'no fetch is started after the deadline');
});

test('a hanging header read waits only for what is left of the deadline', async (t) => {
  let reads = 0;
  // Three slow reads use 87 s of the 90 s; the fourth never arrives.
  const { f, calls, newTimers } = await startCast(t, (fx) => { if (++reads > 3) return 'hang'; fx.advance(29000); });
  assert.equal(calls(), 0);
  const readTimers = newTimers();
  assert.equal(readTimers.length, 1, 'one header read is waiting');
  assert.ok(readTimers[0][1].ms <= INDEX_TIMEOUT - 87000, 'read wait ' + readTimers[0][1].ms + 'ms exceeds the 3000ms left');
  f.advance(readTimers[0][1].ms); f.timers.delete(readTimers[0][0]); readTimers[0][1].fn();
  for (let i = 0; i < 5; i++) await settle();
  assert.equal(calls(), 1, 'the cast proceeds at the deadline');
});
