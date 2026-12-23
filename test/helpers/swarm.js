'use strict';
// The real torrent engine and the real WebTorrent, on this machine only: no DHT, no trackers, no local discovery and no
// router, so a test never reaches the internet. The films are made-up bytes.
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const { createRequire } = require('module');
const OFF = { dht: false, lsd: false, utp: false, tracker: false, natUpnp: false, natPmp: false };
const filename = path.join(process.env.SPRITZ_TEST_APP_ROOT || path.join(__dirname, '../..'), 'src/main/torrent.js');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, ask, ms = 15000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(20)) { const got = await ask(); if (got) return got; }
  throw new Error('waited ' + ms + ' ms for: ' + what);
}

// Every piece checked and written. WebTorrent's `progress` is 1 as soon as the last bytes are in, before that: a film closed in
// between comes back without its last piece, which on GitHub's Mac happened one time in a few.
const stored = (torrent, from = 0, to = torrent.pieces.length - 1) => { for (let i = from; i <= to; i++) if (!torrent.bitfield.get(i)) return false; return to >= from; };

async function swarm(t, { debug = false } = {}) {
  const { default: WebTorrent } = await import('webtorrent');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-swarm-')), clients = [], engines = [];
  const client = (opts) => { const c = new WebTorrent({ ...opts, ...OFF }); clients.push(c); return c; };
  const close = (c) => new Promise((r) => { if (c.destroyed) r(); else c.destroy(() => r()); });
  t.after(async () => { for (const e of engines) e.torrent.teardown(); await Promise.all(clients.map(close)); fs.rmSync(temp, { recursive: true, force: true }); });

  // Someone who has the whole thing. `limit`: how fast they send, in bytes a second. Never a whole number of pieces: WebTorrent
  // reports such a file as one piece short for ever.
  async function friend(films, { limit, name = 'Made up' } = {}) {
    const dir = fs.mkdtempSync(path.join(temp, 'friend-')), c = client(limit ? { uploadLimit: limit } : {});
    const files = Object.entries(films).map(([file, mb]) => { const p = path.join(dir, file); fs.writeFileSync(p, crypto.randomBytes(mb * 1048576 + 4321)); return p; });
    const torrent = await new Promise((r) => c.seed(files, { name: files.length > 1 ? name : path.basename(files[0]), path: path.join(dir, 'shared'), private: true, announceList: [], pieceLength: 1048576 }, r));
    return { client: c, torrent, hash: torrent.infoHash, leave: () => close(c), bytes: (file) => fs.readFileSync(path.join(dir, file)),
      magnet: 'magnet:?xt=urn:btih:' + torrent.infoHash + '&dn=Made+up&x.pe=127.0.0.1:' + c.torrentPort };
  }

  // Spritz's own torrent engine, as main.js makes it. `modules`: stand-ins for what it requires, by the name it uses.
  function spritz({ diskFreeBytes = () => 500 * 1024 ** 3, modules = {} } = {}) {
    const events = [], home = fs.mkdtempSync(path.join(temp, 'mac-')), log = []; let mine = null;
    const real = createRequire(filename);
    const context = { module: { exports: {} }, Date, Buffer, Uint8Array, URL, setTimeout, clearTimeout, setInterval, clearInterval,
      process: Object.assign(Object.create(process), { env: debug ? { SPRITZ_DEBUG: '1' } : {} }),
      console: { log: (...a) => log.push(a.join(' ')), warn() {}, error() {} },
      require: (n) => modules[n] ? modules[n] : n === 'electron' ? { app: { getPath: () => home } }
        // The log also goes to a fixed file in /tmp, which a running Spritz may be writing.
        : n === 'fs' && debug ? Object.assign(Object.create(fs), { writeFileSync: (p, ...a) => p === '/tmp/spritz-torrent.log' ? undefined : fs.writeFileSync(p, ...a), appendFileSync() {} })
        : real(n) };
    vm.runInNewContext(fs.readFileSync(filename, 'utf8'), context, { filename });
    class Local extends WebTorrent { constructor(o) { super({ ...o, ...OFF }); mine = this; clients.push(this); } }
    const torrent = context.module.exports((type, payload) => events.push({ type, ...payload }), { loadWebTorrent: async () => ({ default: Local }), diskFreeBytes });
    const e = { torrent, events, log, home, live: () => mine && mine.torrents[0], clientOf: () => mine,
      // Waits for the next `type` after the events already here when it was called.
      next: (type, ms) => { const from = events.length; return until(type, () => events.slice(from).find((x) => x.type === type), ms); },
      folders: () => { const root = path.join(home, 'spritz/torrents/owned-v1'); try { return fs.readdirSync(root).flatMap((d) => fs.readdirSync(path.join(root, d))).filter((n) => n.startsWith('session-')); } catch (_) { return []; } } };
    engines.push(e); return e;
  }
  return { friend, spritz, client };
}
module.exports = { swarm, until, wait, stored };
