'use strict';
// The finished download on disk (2026-12-22), for the credits check (credits.js): the path of the file being played,
// only once every byte of it is there. Runs the real torrent.js over a stand-in webtorrent client.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const { createRequire } = require('module');
const { EventEmitter } = require('events');
const filename = path.join(__dirname, '..', 'src/main/torrent.js');
const localRequire = createRequire(filename);
const PIECE = 16 * 1024 * 1024; // a real size: a tiny file does not count as a video
const MAGNET = 'magnet:?xt=urn:btih:aaaa&dn=Pack', settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); };

function fixture(t, names) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-complete-')), clients = [];
  class Client extends EventEmitter {
    constructor() { super(); this.torrents = []; clients.push(this); }
    add(src, opts, ready) {
      const tor = new EventEmitter();
      Object.assign(tor, { src, opts, name: 'Pack', infoHash: 'aaaa', downloaded: 0, numPeers: 1, pieceLength: PIECE, pieces: new Array(20), bitfield: { get: () => true },
        downloadSpeed: 0, critical() {}, deselect() {}, select() {}, ready: () => ready(tor), destroy: (o, cb) => { if (cb) cb(); } });
      tor.files = names.map((name, i) => ({ name: path.basename(name), path: name, length: 10 * PIECE, offset: i * 10 * PIECE, _startPiece: i * 10, _endPiece: i * 10 + 9, progress: 0, select() {}, deselect() {} }));
      this.torrents.push(tor); return tor;
    }
    createServer() { const s = new EventEmitter(); s.listening = true; s.listen = () => {}; s.address = () => ({ port: 1 }); return { server: s, opts: {}, wrapRequest() {}, close() {} }; }
    destroy() {}
  }
  const ctx = { module: { exports: {} }, Date, Buffer, process: { env: {} }, console: { log() {}, warn() {}, error() {} },
    require: (n) => n === 'electron' ? { app: { getPath: () => temp } } : localRequire(n), setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {} };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), ctx, { filename });
  const torrent = ctx.module.exports(() => {}, { loadWebTorrent: async () => ({ default: Client }), diskFreeBytes: () => 100 * 1024 ** 3 });
  t.after(() => { torrent.teardown(); fs.rmSync(temp, { recursive: true, force: true }); });
  return { torrent, open: async () => { torrent.add(MAGNET); await settle(); const tor = clients[0].torrents[0]; tor.ready(); await settle(); return tor; } };
}

test('an episode of a pack: its path once it is all there, and only that', async (t) => {
  const f = fixture(t, ['Pack/E01.mkv', 'Pack/E02.mkv']);
  assert.equal(f.torrent.completeFile(MAGNET, 1), null, 'nothing open');
  const tor = await f.open(); f.torrent.selectFile(1); await settle();
  tor.files[1].progress = 0.999; assert.equal(f.torrent.completeFile(MAGNET, 1), null, 'one piece short');
  tor.files[1].progress = 1; assert.equal(f.torrent.completeFile(MAGNET, 1), path.join(tor.opts.path, 'Pack/E02.mkv'));
  assert.equal(f.torrent.completeFile(MAGNET, 0), null, 'the other episode is not');
  assert.equal(f.torrent.completeFile(MAGNET, 7), null, 'no such file');
  assert.equal(f.torrent.completeFile('magnet:?xt=urn:btih:bbbb', 1), null, 'another torrent');
  f.torrent.cancel(); assert.equal(f.torrent.completeFile(MAGNET, 1), null, 'closed: its files are being removed');
});

test('a torrent with one film, whose key has no file number', async (t) => {
  const f = fixture(t, ['Film.mkv']), tor = await f.open();
  tor.files[0].progress = 1; assert.equal(f.torrent.completeFile(MAGNET, null), path.join(tor.opts.path, 'Film.mkv'));
});

test('a file name that points outside the download folder is refused', async (t) => {
  const f = fixture(t, ['../../escape.mkv']), tor = await f.open();
  tor.files[0].progress = 1; assert.equal(f.torrent.completeFile(MAGNET, null), null);
  tor.files[0].path = 'ok.mkv'; assert.equal(f.torrent.completeFile(MAGNET, null), path.join(tor.opts.path, 'ok.mkv'), 'and it was the name that was refused');
});
