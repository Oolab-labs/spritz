'use strict';
// A torrent that webtorrent already destroyed itself (store write failure, bad .torrent fetch,
// rescan failure) must still be retired: its session dir removed and the instance dir freed.
// webtorrent 3.0.21's Torrent._destroy begins `if (this.destroyed) return` and drops the callback,
// so a retire() that waits on destroy()'s callback never finishes.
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

function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-torrent-retire-'));
  const clients = [], events = [];
  class Client extends EventEmitter {
    constructor() { super(); this.torrents = []; clients.push(this); }
    add(src, opts) {
      const tor = new EventEmitter();
      Object.assign(tor, { src, opts, name: src, infoHash: 'hash', downloaded: 0, numPeers: 0, files: [],
        critical() {}, select() {},
        // Mirrors webtorrent 3.0.21: destroying an already-destroyed torrent is a silent no-op.
        destroy(o, cb) {
          if (typeof o === 'function') { cb = o; o = null; }
          if (tor.destroyed) return;
          tor.destroyed = true;
          setImmediate(() => cb && cb(null));
        },
        // webtorrent's internal error path: _destroy(err) closes the store and emits 'error'.
        selfDestruct(err) { tor.destroyed = true; tor.emit('error', err); } });
      this.torrents.push(tor); return tor;
    }
    destroy() { this.destroyed = true; }
  }
  const context = { module: { exports: {} }, Date, Buffer, process: { env: {} },
    console: { log() {}, warn() {}, error() {} },
    require: (n) => n === 'electron' ? { app: { getPath: () => temp } } : localRequire(n),
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {} };
  vm.runInNewContext(source, context, { filename });
  const torrent = context.module.exports((type, payload) => events.push({ type, payload }),
    { loadWebTorrent: async () => ({ default: Client }), diskFreeBytes: () => 1e15 });
  t.after(() => { torrent.teardown(); fs.rmSync(temp, { recursive: true, force: true }); });
  return { temp, torrent, clients, events };
}
const tick = () => new Promise((r) => setImmediate(r));

test('cancel after webtorrent self-destroyed the torrent still removes its session dir', async (t) => {
  const f = fixture(t);
  await f.torrent.add('A');
  const a = f.clients[0].torrents[0];
  const sessionDir = a.opts.path;
  fs.writeFileSync(path.join(sessionDir, 'partial.bin'), 'partial download');
  a.selfDestruct(new Error('store write failed'));
  assert.equal(f.events.at(-1).type, 'torrent:error');
  f.torrent.cancel();
  await tick(); await tick();
  assert.equal(fs.existsSync(sessionDir), false, 'session dir of the self-destroyed torrent was leaked');
});

test('a self-destroyed torrent does not block instance cleanup at teardown', async (t) => {
  const f = fixture(t);
  await f.torrent.add('A');
  const a = f.clients[0].torrents[0];
  const instanceDir = path.dirname(a.opts.path);
  a.selfDestruct(new Error('invalid torrent'));
  f.torrent.cancel();
  f.torrent.teardown();
  await tick(); await tick();
  assert.equal(fs.existsSync(instanceDir), false, 'instance dir retained because retirement never finished');
});
