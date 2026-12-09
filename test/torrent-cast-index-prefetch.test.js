'use strict';

// Casting a still-downloading MP4 whose moov index sits at the END of the file must actually pull
// that index forward. ensureIndexForCast used to "prioritise" it with t.select(from, to, 1) plus
// t.critical(from, to). Neither does that in webtorrent 3: the whole file is already selected at
// priority 0, and Selections.concatenate widens any range inside it back to the whole file (now at
// priority 1, still walked head-first), while the critical marks are wiped by the next progress
// tick. The tail pieces waited their sequential turn and the TV sat idle for up to INDEX_TIMEOUT.
//
// What does pull a distant range in webtorrent 3 is a read stream over it: its iterator makes its
// own isStreamSelection entry that concatenate never merges. These tests pin that the cast path
// opens exactly such a stream over the moov bytes, never escalates the whole-file selection, and
// releases the stream once the wait ends (done, timeout or cancel).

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

const PIECE = 4194304, LENGTH = 5 * PIECE;         // one file, pieces 0-4
const MOOV_SIZE = 1048576, MOOV_AT = LENGTH - MOOV_SIZE; // tail moov, entirely inside piece 4
const MOOV_PIECE = 4;

// A tail-moov MP4: ftyp (32) | mdat (to the moov) | moov.
function fileBytes(start, end) {
  const boxes = [[0, 32, 'ftyp'], [32, MOOV_AT - 32, 'mdat'], [MOOV_AT, MOOV_SIZE, 'moov']];
  const out = Buffer.alloc(end - start + 1);
  for (const [at, size, type] of boxes) {
    if (at < start || at + 8 > end + 1) continue;
    out.writeUInt32BE(size, at - start); out.write(type, at - start + 4);
  }
  return out;
}

function fixture(t) {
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
      const file = { name: 'Movie.mp4', path: 'Movie.mp4', length: LENGTH, offset: 0, _startPiece: 0, _endPiece: 4,
        select() {}, deselect() {},
        createReadStream: ({ start, end }) => {
          const s = new EventEmitter(); s.opts = { start, end };
          s.resume = () => { s.flowing = true; return s; };
          s.destroy = () => { if (s.destroyed) return; s.destroyed = true; s.emit('close'); };
          streams.push(s);
          // Box-header reads (16 bytes) complete at once; anything bigger waits on the swarm.
          if (end - start + 1 <= 16) queueMicrotask(() => { s.emit('data', fileBytes(start, end)); s.emit('end'); s.emit('close'); });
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
  const poll = () => { const e = [...timers].find(([, v]) => v.ms === 400); assert.ok(e, 'an index poll is scheduled'); timers.delete(e[0]); e[1].fn(); };
  return { torrent, clients, events, timers, have, streams, selects, poll, advance: (ms) => { now += ms; } };
}

const settle = () => new Promise((r) => setImmediate(r));
async function castTailMoov(t) {
  const f = fixture(t); await f.torrent.add('A');
  f.clients[0].torrents[0].ready(); f.torrent.selectFile(0);
  let calls = 0; f.torrent.ensureIndexForCast(() => calls++);
  await settle();
  const pull = f.streams.find((s) => s.opts.start === MOOV_AT && s.opts.end > MOOV_AT + 15);
  return { f, pull, calls: () => calls };
}

test('a tail moov is pulled by a read stream over exactly its bytes, not by widening the file selection', async (t) => {
  const { f, pull } = await castTailMoov(t);
  assert.ok(f.events.some((e) => e.type === 'toast'), 'the cast path decided the index needs fetching');
  assert.ok(pull, 'a read stream over the moov range was opened');
  assert.deepEqual(pull.opts, { start: MOOV_AT, end: MOOV_AT + MOOV_SIZE - 1 });
  assert.equal(pull.flowing, true, 'the stream is drained so its iterator keeps requesting pieces');
  // A range select inside the whole-file selection only re-prioritises the whole file head-first.
  assert.deepEqual(f.selects.filter(([from, to]) => from <= MOOV_PIECE && to >= MOOV_PIECE), []);
});

test('the pull stream is released once the index is on disk, and the cast proceeds', async (t) => {
  const { f, pull, calls } = await castTailMoov(t);
  assert.ok(pull); assert.equal(pull.destroyed, undefined);
  f.have.add(MOOV_PIECE); f.poll();
  assert.equal(calls(), 1); assert.equal(pull.destroyed, true);
});

test('the pull stream is released when the index wait times out', async (t) => {
  const { f, pull, calls } = await castTailMoov(t);
  assert.ok(pull);
  f.advance(90001); f.poll();
  assert.equal(calls(), 1); assert.equal(pull.destroyed, true);
});

test('cancel releases the pull stream and the cast callback never fires', async (t) => {
  const { f, pull, calls } = await castTailMoov(t);
  assert.ok(pull);
  f.torrent.cancel();
  assert.equal(pull.destroyed, true); assert.equal(f.timers.size, 0); assert.equal(calls(), 0);
});

// The renderer's cast watchdog must not count this wait as the TV's (cast-watchdog-index-wait.test.js), so
// main reports its start and its end, on every way out of it, exactly once each.
const indexWaits = (f) => f.events.filter((e) => e.type === 'cast-event' && e.payload.type === 'index-wait').map((e) => e.payload.waiting);

test('the index wait is reported to the renderer when it starts and when the index arrives', async (t) => {
  const { f } = await castTailMoov(t);
  assert.deepEqual(indexWaits(f), [true], 'the wait is reported before the TV is contacted');
  f.have.add(MOOV_PIECE); f.poll();
  assert.deepEqual(indexWaits(f), [true, false]);
});

test('the end of the index wait is reported on timeout and on cancel', async (t) => {
  const a = await castTailMoov(t);
  a.f.advance(90001); a.f.poll();
  assert.deepEqual(indexWaits(a.f), [true, false]);
  const b = await castTailMoov(t);
  b.f.torrent.cancel();
  assert.deepEqual(indexWaits(b.f), [true, false]);
});
