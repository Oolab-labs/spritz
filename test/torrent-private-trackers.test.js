'use strict';
// A private torrent (BEP 27) must only announce to the trackers inside it. Spritz used to pass its public
// tracker list to every torrent as the per-torrent `announce` option, which webtorrent 3.0.21 appends without
// looking at the private flag (lib/torrent.js: `parsedTorrent.announce.concat(this.announce)`). The client-level
// list (`new WebTorrent({ tracker: { announce } })`) is the one webtorrent skips for private torrents.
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

function run(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-private-trk-'));
  const clients = [];
  class Client extends EventEmitter {
    constructor(opts) { super(); this.ctorOpts = opts; this.torrents = []; clients.push(this); }
    add(src, opts) { const tor = new EventEmitter(); Object.assign(tor, { src, opts, files: [] }); this.torrents.push(tor); return tor; }
    createServer() { const s = new EventEmitter(); s.listen = () => {}; s.address = () => ({ port: 1 }); return { server: s, close() {} }; }
    destroy() {}
  }
  const context = { module: { exports: {} }, Date, Buffer, process: { env: {} }, console: { log() {}, warn() {}, error() {} },
    require: (n) => n === 'electron' ? { app: { getPath: () => temp } } : localRequire(n),
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {} };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), context, { filename });
  const torrent = context.module.exports(() => {}, { loadWebTorrent: async () => ({ default: Client }) });
  t.after(() => { torrent.teardown(); fs.rmSync(temp, { recursive: true, force: true }); });
  return { torrent, clients };
}

test('the public trackers go to the client default list, not to each torrent', async (t) => {
  const f = run(t);
  await f.torrent.add('magnet:?xt=urn:btih:' + 'a'.repeat(40));
  const c = f.clients[0];
  assert.ok(c, 'a client was created');
  const list = c.ctorOpts && c.ctorOpts.tracker && c.ctorOpts.tracker.announce;
  assert.ok(Array.isArray(list) && list.length > 5, 'the public trackers are the client default tracker list');
  assert.equal(c.torrents[0].opts.announce, undefined, 'no per-torrent announce: webtorrent adds that even to private torrents');
});

// The contract the fix relies on, against the real webtorrent: the client default list is skipped for a
// private torrent and used for a public one. Trackers point at a closed local port; DHT and LSD are off.
async function announceFor(isPrivate, perTorrent) {
  const { default: WebTorrent } = await import('webtorrent');
  const { default: bencode } = await import('bencode');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-private-wt-'));
  const own = 'udp://127.0.0.1:9/own';
  const pub = 'udp://127.0.0.1:9/public';
  const info = { name: 'x.mkv', 'piece length': 16384, pieces: Buffer.alloc(20), length: 1 };
  if (isPrivate) info.private = 1;
  const buf = Buffer.from(bencode.encode({ announce: own, info }));
  const client = new WebTorrent({ dht: false, lsd: false, utp: false, tracker: perTorrent ? {} : { announce: [pub] } });
  try {
    const tor = client.add(buf, perTorrent ? { path: dir, announce: [pub] } : { path: dir });
    await new Promise((resolve, reject) => { tor.once('infoHash', resolve); tor.once('error', reject); });
    return { own, pub, announce: tor.announce.slice(), priv: tor.private };
  } finally {
    await new Promise((r) => client.destroy(() => r()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('webtorrent skips the client default trackers for a private torrent', async () => {
  const r = await announceFor(true);
  assert.equal(r.priv, true);
  assert.deepEqual(r.announce, [r.own]);
});

test('webtorrent uses the client default trackers for a public torrent', async () => {
  const r = await announceFor(false);
  assert.ok(r.announce.includes(r.own) && r.announce.includes(r.pub), JSON.stringify(r.announce));
});

test('the old way leaked: a per-torrent announce list is added even to a private torrent', async () => {
  const r = await announceFor(true, true);
  assert.equal(r.priv, true);
  assert.ok(r.announce.includes(r.pub), 'webtorrent 3.0.21 appends opts.announce regardless of the private flag');
});
