'use strict';
// A multi-file pack waits in the renderer's file picker after metadata. Until the user picks,
// nothing should be downloading: webtorrent's default selects the whole torrent on metadata, so
// an open picker pulled the pack (usually episode 1 or extras) in piece order and could fill the
// disk to the reserve before anything was chosen. With nothing selected, the 40 s "no seeders"
// stall watch must also wait for the pick, or a slow chooser gets a false dead-torrent error.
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
const STALL_TIMEOUT = 40000;

function fixture(t, names) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-torrent-pick-'));
  const clients = [], events = [], timers = new Map(); let seq = 0;
  class Client extends EventEmitter {
    constructor() { super(); this.torrents = []; clients.push(this); }
    add(src, opts, ready) {
      const tor = new EventEmitter();
      Object.assign(tor, { src, opts, name: src, infoHash: 'h', downloaded: 0, numPeers: 1,
        pieceLength: 4194304, bitfield: { get: () => false }, downloadSpeed: 0, files: [],
        critical() {}, select() {}, ready: () => ready(tor), destroy: (o, cb) => { tor.destroyed = true; if (cb) cb(); } });
      tor.files = names.map((name, i) => ({ name, path: name, length: 20 * 1024 * 1024,
        offset: i * 20 * 1024 * 1024, _startPiece: i * 5, _endPiece: i * 5 + 4, select() {}, deselect() {} }));
      this.torrents.push(tor); return tor;
    }
    createServer() {
      const socket = new EventEmitter(); socket.listening = false;
      socket.listen = () => { socket.listening = true; };
      socket.address = () => ({ port: 23456 });
      return { server: socket, opts: {}, wrapRequest() {}, close() {} };
    }
    destroy() {}
  }
  const context = { module: { exports: {} }, Date, Buffer, process: { env: {} }, console: { log() {}, warn() {}, error() {} },
    require: (n) => n === 'electron' ? { app: { getPath: () => temp } } : localRequire(n),
    setTimeout: (fn, ms) => { timers.set(++seq, { fn, ms }); return seq; }, clearTimeout: (id) => timers.delete(id),
    setInterval: (fn, ms) => { timers.set(++seq, { fn, ms, interval: true }); return seq; }, clearInterval: (id) => timers.delete(id) };
  vm.runInNewContext(source, context, { filename });
  const torrent = context.module.exports((type, payload) => events.push({ type, payload }),
    { loadWebTorrent: async () => ({ default: Client }), diskFreeBytes: () => 500 * 1024 ** 3 });
  t.after(() => { torrent.teardown(); fs.rmSync(temp, { recursive: true, force: true }); });
  const fireStall = () => { for (const [id, x] of [...timers]) if (x.ms === STALL_TIMEOUT) { timers.delete(id); x.fn(); } };
  return { torrent, clients, events, timers, fireStall };
}
const stallArmed = (f) => [...f.timers.values()].some((x) => x.ms === STALL_TIMEOUT);
const errors = (f) => f.events.filter((e) => e.type === 'torrent:error');

test('torrents are added with nothing selected, so an open pack picker downloads nothing', async (t) => {
  const f = fixture(t, ['S01E01.mkv', 'S01E02.mkv']);
  await f.torrent.add('pack');
  assert.equal(f.clients[0].torrents[0].opts.deselect, true);
});

test('the stall watch waits for the pick while the pack picker is open', async (t) => {
  const f = fixture(t, ['S01E01.mkv', 'S01E02.mkv']);
  await f.torrent.add('pack'); f.clients[0].torrents[0].ready();
  assert.equal(stallArmed(f), false, 'no stall timer while nothing is selected');
  f.fireStall(); assert.equal(errors(f).length, 0);
  f.torrent.selectFile(1);
  assert.equal(stallArmed(f), true, 'the pick arms the stall watch');
  f.fireStall();
  assert.match(errors(f)[0].payload.message, /no seeders/);
});

test('a single-file torrent still arms the stall watch at metadata', async (t) => {
  const f = fixture(t, ['Movie.mkv']);
  await f.torrent.add('movie'); f.clients[0].torrents[0].ready();
  assert.equal(stallArmed(f), true);
  f.fireStall();
  assert.match(errors(f)[0].payload.message, /no seeders/);
});
