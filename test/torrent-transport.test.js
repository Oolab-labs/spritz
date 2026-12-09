'use strict';
// The torrent client must connect to peers over TCP, not uTP.
// webtorrent tries uTP first for every IPv4 peer whenever utp-native loads (it does, in the packaged app).
// Measured 2026-12-09 on the same swarms, interleaved: uTP-first pulled 16–31 Mbps in the first 15 s,
// TCP 72–81 Mbps (line rate), and first frame came ~1.5 s sooner. uTP's congestion control yields
// to everything else on the line, so the stream starved while peers were plentiful.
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

test('the WebTorrent client is created with uTP turned off', async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-torrent-transport-'));
  const made = [];
  class Client extends EventEmitter {
    constructor(opts) { super(); this.opts = opts; this.torrents = []; made.push(this); }
    add(src, opts) { const tor = new EventEmitter(); Object.assign(tor, { src, opts, files: [], destroy() {} }); this.torrents.push(tor); return tor; }
    destroy() {}
  }
  const context = { module: { exports: {} }, Date, Buffer, process: { env: {} }, console: { log() {}, warn() {}, error() {} },
    require: (n) => n === 'electron' ? { app: { getPath: () => temp } } : localRequire(n),
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {} };
  vm.runInNewContext(source, context, { filename });
  const torrent = context.module.exports(() => {}, { loadWebTorrent: async () => ({ default: Client }) });
  t.after(() => { torrent.teardown(); fs.rmSync(temp, { recursive: true, force: true }); });

  await torrent.add('magnet:?xt=urn:btih:209c8226b299b308beaf2b9cd3fb49212dbd13ec');

  assert.equal(made.length, 1, 'one client is created for the add');
  assert.equal(made[0].opts.utp, false, 'uTP must be off: webtorrent otherwise connects uTP-first');
  assert.equal(made[0].opts.dht, true, 'DHT stays on');
  assert.equal(made[0].opts.maxConns, 200, 'the wide connection cap stays');
});

test('the client-construction comment no longer claims Spritz was TCP-only by default', () => {
  assert.doesNotMatch(source, /we're TCP-only/, 'the old comment was wrong: uTP was on, and that is why it went unnoticed');
});
