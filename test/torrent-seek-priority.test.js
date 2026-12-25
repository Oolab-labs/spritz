'use strict';
// A TV seek must not raise the whole torrent file to priority 1.
//
// ensureBytes() used to call t.select(win.at, win.end, 1) on the seek window. That window lies inside
// the whole-file priority-0 selection file.select() made, and webtorrent's Selections.concatenate
// widens any range inside an existing selection to the whole of it at the higher priority, then
// drops the old p0 entry. So after the first ranged GET with start > 0 the background download ran
// at p1 for the rest of the session, and shufflePriority split peer slots between it and the TV's
// own p1 stream read. Same mechanism 7e22248 removed from the handoff path.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { createRequire } = require('module');
const { pathToFileURL } = require('url');
const { EventEmitter } = require('events');
const filename = path.join(process.env.SPRITZ_TEST_APP_ROOT || path.join(__dirname, '..'), 'src/main/torrent.js');
const localRequire = createRequire(filename);
const source = fs.readFileSync(filename, 'utf8');

function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-torrent-seekprio-'));
  const clients = [], timers = new Map(); let seq = 0;
  class Client extends EventEmitter {
    constructor() { super(); this.torrents = []; clients.push(this); }
    add(src, opts, ready) {
      const tor = new EventEmitter();
      tor.selects = []; tor.criticals = [];
      Object.assign(tor, { src, opts, name: src, infoHash: 'h', downloaded: 0, numPeers: 1,
        pieceLength: 4194304, bitfield: { get: () => false }, downloadSpeed: 0, files: [], _critical: [],
        critical(a, b) { tor.criticals.push([a, b]); }, select(a, b, p) { tor.selects.push([a, b, p]); },
        ready: () => ready(tor), destroy: (o, cb) => { tor.destroyed = true; if (cb) cb(); } });
      tor.files = [{ name: 'A.mkv', path: 'A.mkv', length: 200 * 1024 * 1024, offset: 0,
        _startPiece: 0, _endPiece: 49, select() {}, deselect() {} }];
      this.torrents.push(tor); return tor;
    }
    createServer() {
      const socket = new EventEmitter(); socket.listening = true;
      socket.listen = () => {}; socket.address = () => ({ port: 23456 });
      return { server: socket, opts: {}, wrapRequest() {}, close() {} };
    }
    destroy() {}
  }
  const context = { module: { exports: {} }, Date, Buffer, process: { env: {} }, console: { log() {}, warn() {}, error() {} },
    require: (n) => n === 'electron' ? { app: { getPath: () => temp } } : localRequire(n),
    setTimeout: (fn, ms) => { timers.set(++seq, { fn, ms }); return seq; }, clearTimeout: (id) => timers.delete(id),
    setInterval: (fn, ms) => { timers.set(++seq, { fn, ms }); return seq; }, clearInterval: (id) => timers.delete(id) };
  vm.runInNewContext(source, context, { filename });
  const torrent = context.module.exports(() => {}, { loadWebTorrent: async () => ({ default: Client }) });
  t.after(() => { torrent.teardown(); fs.rmSync(temp, { recursive: true, force: true }); });
  return { torrent, clients };
}

test('a seek window inside the whole-file selection would raise the whole file to p1 (webtorrent merge)', async () => {
  // Pins the webtorrent behaviour the fix depends on, so an upgrade that changes it is noticed.
  // By its file: URL: import() reads what it is given as a URL, and takes a Windows path ("D:\…") for one with the scheme "d:".
  const { Selections } = await import(pathToFileURL(localRequire.resolve('webtorrent/lib/selections.js')).href);
  const s = new Selections();
  s.insert({ from: 0, to: 49, offset: 0, priority: 0 });   // file.select()
  s.insert({ from: 30, to: 33, offset: 0, priority: 1 });  // the old seek select
  assert.equal(s.length, 1);
  assert.deepEqual({ from: s.get(0).from, to: s.get(0).to, priority: s.get(0).priority }, { from: 0, to: 49, priority: 1 });
});

test('ensureBytes marks the seek window critical without a torrent-level select', async (t) => {
  const f = fixture(t); await f.torrent.add('A'); const tor = f.clients[0].torrents[0]; tor.ready();
  f.torrent.selectFile(0);
  tor.selects.length = 0; tor.criticals.length = 0;
  f.torrent.ensureBytes(120 * 1024 * 1024, () => {});
  assert.ok(tor.criticals.length > 0, 'the seek window is still marked critical');
  const [at] = tor.criticals[tor.criticals.length - 1];
  assert.equal(at, 30, 'critical window starts at the seek target piece');
  assert.deepEqual(tor.selects, [], 'no select: it would merge into the whole-file selection at p1');
});
