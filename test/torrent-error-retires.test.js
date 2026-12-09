'use strict';
// When webtorrent destroys a torrent on error (store write failure, bad .torrent, rescan failure) it
// emits 'error' on the already-dead torrent. The handler only sent torrent:error and left `active`
// on the corpse, so the 1 s progress poll and the stall timer kept reading it until something called
// cancel(). The renderer's stop() does ask, but main refuses torrent:cancel while a cast is live
// (torrentCancelDeferred), so during a cast nothing retired it.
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
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-torrent-error-'));
  const clients = [], events = [], intervals = new Map(), timeouts = new Map();
  let nextId = 1;
  class Client extends EventEmitter {
    constructor() { super(); this.torrents = []; clients.push(this); }
    add(src, opts, onMeta) {
      const tor = new EventEmitter();
      Object.assign(tor, { src, opts, onMeta, name: src, infoHash: 'hash', downloaded: 0, numPeers: 0,
        files: [{ name: 'readme.txt', path: 'readme.txt', length: 10, deselect() {} }],
        critical() {}, select() {},
        destroy(o, cb) {
          if (typeof o === 'function') { cb = o; o = null; }
          if (tor.destroyed) return; // webtorrent 3.0.21: destroying a destroyed torrent is a silent no-op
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
    setTimeout: (fn, ms) => { const id = nextId++; timeouts.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => { timeouts.delete(id); },
    setInterval: (fn, ms) => { const id = nextId++; intervals.set(id, { fn, ms }); return id; },
    clearInterval: (id) => { intervals.delete(id); } };
  vm.runInNewContext(source, context, { filename });
  const torrent = context.module.exports((type, payload) => events.push({ type, payload }),
    { loadWebTorrent: async () => ({ default: Client }), diskFreeBytes: () => 1e15 });
  t.after(() => { torrent.teardown(); fs.rmSync(temp, { recursive: true, force: true }); });
  return { torrent, clients, events, intervals, timeouts };
}
const tick = () => new Promise((r) => setImmediate(r));

test('a torrent webtorrent destroyed on error is retired: timers stop and its session dir goes', async (t) => {
  const f = fixture(t);
  await f.torrent.add('A');
  const a = f.clients[0].torrents[0];
  a.onMeta(a); // metadata arrives: the progress poll and the stall timer start
  assert.equal(f.intervals.size, 1, 'progress poll should be running after metadata');
  const sessionDir = a.opts.path;
  assert.ok(fs.existsSync(sessionDir));

  a.selfDestruct(new Error('store write failed'));
  // No cancel() from outside: a live cast makes main refuse the renderer's torrent:cancel.
  await tick(); await tick();

  const err = f.events.filter((e) => e.type === 'torrent:error').at(-1);
  assert.equal(err && err.payload.message, 'store write failed', 'renderer must still get torrent:error');
  assert.equal(f.intervals.size, 0, 'progress poll still polling the destroyed torrent');
  const stall = [...f.timeouts.values()].filter((x) => x.ms >= 10000);
  assert.equal(stall.length, 0, 'stall timer still armed for the destroyed torrent');
  assert.equal(fs.existsSync(sessionDir), false, 'destroyed torrent was not retired (session dir kept)');
});
