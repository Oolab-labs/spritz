'use strict';
// Switching episodes in a pack while one is playing must not starve the new episode's head.
//
// mpv keeps its HTTP read of the old episode open until torrent:ready hands it the new URL. That read
// is a webtorrent FileIterator, which holds a priority-1 STREAM selection over the rest of the old
// file. go() deselected each file, but Selections.remove skips stream selections, so the p1 remainder
// of the episode being left stayed first in the order trySelectWire walks, ahead of the new file's
// p0 head: the spinner sat until PREBUFFER_TIMEOUT. Separately, the per-file deselect loop ran a full
// wire update once per file; one range deselect does the same thing in one pass.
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

async function fixture(t) {
  // The real webtorrent Selections, so the stream/non-stream remove rules are the library's own.
  // By its file: URL: import() reads what it is given as a URL, and takes a Windows path ("D:\…") for one with the scheme "d:".
  const { Selections } = await import(pathToFileURL(localRequire.resolve('webtorrent/lib/selections.js')).href);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-pack-switch-'));
  const clients = [], timers = new Map(); let seq = 0;
  class Client extends EventEmitter {
    constructor() { super(); this.torrents = []; clients.push(this); }
    add(src, opts, ready) {
      const tor = new EventEmitter();
      tor.updates = 0; // one per _updateSelections, i.e. one full wire walk each
      Object.assign(tor, { src, opts, name: src, infoHash: 'h', downloaded: 0, numPeers: 1,
        pieceLength: 4194304, pieces: new Array(150), bitfield: { get: () => false }, downloadSpeed: 0, _critical: [],
        _selections: new Selections(),
        _select(a, b, p, notify, stream = false) {
          tor._selections.insert({ from: a, to: b, offset: 0, priority: Number(p) || 0, notify, isStreamSelection: stream });
          tor._selections.sort((x, y) => y.priority - x.priority); tor.updates++;
        },
        select(a, b, p) { tor._select(a, b, p, null, false); },
        _deselect(a, b, stream = false) { tor._selections.remove({ from: a, to: b, isStreamSelection: stream }); tor.updates++; },
        deselect(a, b) { tor._deselect(a, b, false); },
        critical() { tor.updates++; },
        ready: () => ready(tor), destroy: (o, cb) => { tor.destroyed = true; if (cb) cb(); } });
      const mk = (name, s, e) => ({ name, path: name, length: (e - s + 1) * 4194304, offset: s * 4194304,
        _startPiece: s, _endPiece: e, _iterators: new Set(),
        select(p) { tor.select(s, e, p); }, deselect() { tor.deselect(s, e); } });
      tor.files = [mk('S01E01.mkv', 0, 49), mk('S01E02.mkv', 50, 99), mk('S01E03.mkv', 100, 149)];
      tor.selectAll = () => tor.select(0, 149); // webtorrent does this on metadata without deselect:true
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
  await torrent.add('pack');
  const tor = clients[0].torrents[0]; tor.selectAll(); tor.ready();
  // mpv opens episode 1 and reads from piece 10: webtorrent's FileIterator makes a p1 stream selection.
  const openRead = (file, from) => {
    const it = { _startPiece: from, _endPiece: file._endPiece };
    tor._select(it._startPiece, it._endPiece, 1, null, true); file._iterators.add(it); return it;
  };
  return { torrent, tor, openRead };
}

const plain = (s) => ({ from: s.from, to: s.to, priority: s.priority, stream: !!s.isStreamSelection });

test('switching episodes puts the new head first, not the old episode\'s still-open read', async (t) => {
  const { torrent, tor, openRead } = await fixture(t);
  torrent.selectFile(0);
  const read = openRead(tor.files[0], 10);
  torrent.selectFile(1); // the playlist menu / Prev / Up Next "play now" while E01 still plays
  const walk = [...tor._selections].map(plain);
  assert.deepEqual(walk[0], { from: 50, to: 99, priority: 0, stream: false },
    'the first selection trySelectWire walks is the new episode from its head; got ' + JSON.stringify(walk));
  assert.equal(walk.length, 1, 'nothing of the old episode is left selected');
  assert.ok(tor.files[0]._iterators.has(read), 'the old read is not destroyed: mpv sees no EOF before the handoff');
  // When mpv is handed the new URL the old read closes and removes its stream selection; that must be harmless.
  tor._deselect(read._startPiece, read._endPiece, true);
  assert.deepEqual([...tor._selections].map(plain), [{ from: 50, to: 99, priority: 0, stream: false }]);
});

test('re-selecting the playing file leaves its own read selection alone', async (t) => {
  const { torrent, tor, openRead } = await fixture(t);
  torrent.selectFile(1);
  openRead(tor.files[1], 60);
  torrent.selectFile(1);
  assert.ok([...tor._selections].some((s) => s.isStreamSelection && s.from === 60), 'own stream selection kept');
});

test('picking a file deselects in one pass, not one wire update per file', async (t) => {
  const { torrent, tor } = await fixture(t);
  tor.updates = 0;
  torrent.selectFile(2);
  // one deselect + one select + one critical; the old loop added one update per file in the pack.
  assert.equal(tor.updates, 3, 'wire updates on pick: ' + tor.updates);
  assert.deepEqual([...tor._selections].map(plain), [{ from: 100, to: 149, priority: 0, stream: false }]);
});
