'use strict';
// Closing the window on macOS leaves the app running (window-all-closed does not quit on darwin) and
// the Dock icon re-creates it. The window 'closed' handler used to call torrent.teardown(), which
// disposes the one torrent instance main.js ever creates: every later add() returned at once, so a
// magnet opened in the reopened window sat on 'connecting…' forever with no error and no timeout.
// Here the real 'closed' handler from main.js runs against the real torrent module.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { createRequire } = require('module');
const { EventEmitter } = require('events');
const ROOT = process.env.SPRITZ_TEST_APP_ROOT || path.join(__dirname, '..');
const torrentFile = path.join(ROOT, 'src/main/torrent.js');
const mainSource = fs.readFileSync(path.join(ROOT, 'src/main/main.js'), 'utf8');

function closedHandlerSource() {
  const head = "mainWindow.on('closed', () => {";
  const start = mainSource.indexOf(head);
  assert.ok(start >= 0, 'main.js window closed handler not found');
  let depth = 0;
  for (let i = start + head.length - 1; i < mainSource.length; i++) {
    if (mainSource[i] === '{') depth++;
    else if (mainSource[i] === '}' && --depth === 0) return mainSource.slice(start, i + 1) + ');';
  }
  throw new Error('unbalanced closed handler');
}

function torrentFixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-torrent-close-'));
  const clients = [], events = [];
  class Client extends EventEmitter {
    constructor() { super(); this.torrents = []; clients.push(this); }
    add(src, opts) {
      const tor = new EventEmitter();
      Object.assign(tor, { src, opts, name: src, files: [], destroy: (o, cb) => { tor.destroyed = true; if (cb) cb(); } });
      this.torrents.push(tor); return tor;
    }
    destroy() { this.destroyed = true; }
  }
  const context = { module: { exports: {} }, Date, Buffer, process: { env: {} }, console: { log() {}, warn() {}, error() {} },
    require: (n) => n === 'electron' ? { app: { getPath: () => temp } } : createRequire(torrentFile)(n),
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {} };
  vm.runInNewContext(fs.readFileSync(torrentFile, 'utf8'), context, { filename: torrentFile });
  const torrent = context.module.exports((type, payload) => events.push({ type, payload }),
    { loadWebTorrent: async () => ({ default: Client }), diskFreeBytes: () => 1e15 });
  t.after(() => { torrent.teardown(); fs.rmSync(temp, { recursive: true, force: true }); });
  return { torrent, clients, events };
}

function closeWindow(torrent) {
  const handlers = {};
  const noop = { teardown() {}, stop() {} };
  const sandbox = { torrent, mpvAddon: null, receivers: null, lan: noop, cast: noop, dlna: noop,
    mini: true, prevBounds: {}, psbId: -1, mainWindow: { on: (ev, fn) => { handlers[ev] = fn; } } };
  vm.runInNewContext(closedHandlerSource(), sandbox);
  assert.equal(typeof handlers.closed, 'function');
  handlers.closed();
}

test('closing the window stops the current torrent but a reopened window can still add one', async (t) => {
  const f = torrentFixture(t);
  await f.torrent.add('magnet:?xt=urn:btih:first');
  const first = f.clients[0].torrents[0];
  closeWindow(f.torrent);
  assert.equal(first.destroyed, true, 'the playing torrent keeps downloading after its window closed');
  await f.torrent.add('magnet:?xt=urn:btih:second');
  const added = f.clients.flatMap((c) => c.torrents).map((x) => x.src);
  assert.ok(added.includes('magnet:?xt=urn:btih:second'),
    'torrent.add after the window was closed and reopened did nothing (module disposed)');
});
