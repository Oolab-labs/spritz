'use strict';
// When a closed torrent's pieces may stay and when they must go (torrent-keeps-pieces.test.js shows them being used, with
// the real library). Here WebTorrent, the clock and the disk are stand-ins, so each rule can be set up exactly.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const { createRequire } = require('module'), { EventEmitter } = require('events');
const filename = path.join(process.env.SPRITZ_TEST_APP_ROOT || path.join(__dirname, '..'), 'src/main/torrent.js');
const real = createRequire(filename), GB = 1024 ** 3, STALL = 40000, NOT_TAKEN = 600000;
const magnet = (c) => 'magnet:?xt=urn:btih:' + c.repeat(40);

function fixture(t, { free = 500 * GB, slowClose = false } = {}) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-keep-')), added = [], events = [], timers = new Map(), repeats = new Map(), disk = { free }; let seq = 0;
  class Client extends EventEmitter {
    add(src, opts, ready) {
      const bits = new Uint8Array(opts.bitfield || 2), tor = new EventEmitter();
      Object.assign(tor, { src, opts, name: 'T', infoHash: (/btih:([0-9a-z]+)/i.exec(String(src)) || [])[1]?.toLowerCase() || 'h', numPeers: 0, downloadSpeed: 0, wires: [], pieceLength: 4194304, length: 10 * 4194304, torrentFile: Buffer.from('torrent file of ' + src),
        bitfield: { buffer: bits, get: (i) => !!(bits[i >> 3] & (128 >> (i % 8))) }, pieces: Array(10).fill(null),
        get: (...pieces) => pieces.forEach((i) => { bits[i >> 3] |= 128 >> (i % 8); }), critical() {}, select() {}, deselect() {}, ready: () => ready(tor),
        destroy: (o, cb) => { tor.destroyed = true; tor.storeGone = !!o.destroyStore; tor.closed = cb; if (!slowClose) cb(); } });
      Object.defineProperty(tor, 'downloaded', { get: () => tor.pieces.filter((_, i) => tor.bitfield.get(i)).length * 4194304 });
      tor.files = ['E1.mkv', 'E2.mkv'].map((name, i) => ({ name, path: name, streamURL: '/' + name, length: 5 * 4194304, offset: i * 5 * 4194304, _startPiece: i * 5, _endPiece: i * 5 + 4, progress: 0, select() {} }));
      fs.writeFileSync(path.join(opts.path, 'E1.mkv'), 'x'); added.push(tor); return tor;
    }
    createServer() { const server = Object.assign(new EventEmitter(), { listening: true, listen() {}, address: () => ({ port: 1 }) }); return { server, opts: {}, wrapRequest() {}, close() {} }; }
    destroy() {}
  }
  const context = { module: { exports: {} }, Date, Buffer, Uint8Array, process: { env: {} }, console: { log() {}, warn() {}, error() {} },
    require: (n) => n === 'electron' ? { app: { getPath: () => temp } } : real(n),
    setTimeout: (fn, ms) => { timers.set(++seq, { fn, ms }); return seq; }, clearTimeout: (id) => timers.delete(id), setInterval: (fn, ms) => { repeats.set(++seq, { fn, ms }); return seq; }, clearInterval: (id) => repeats.delete(id) };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), context, { filename });
  const torrent = context.module.exports((type, payload) => events.push({ type, ...payload }), { loadWebTorrent: async () => ({ default: Client }), diskFreeBytes: () => disk.free });
  t.after(() => { torrent.teardown(); fs.rmSync(temp, { recursive: true, force: true }); });
  const f = { temp, torrent, added, events, disk, last: () => added[added.length - 1], url: () => events.filter((e) => e.type === 'torrent:ready').map((e) => e.url).pop(), errors: () => events.filter((e) => e.type === 'torrent:error').map((e) => e.message),
    fire: (ms) => { for (const [id, x] of [...timers]) if (x.ms === ms) { timers.delete(id); x.fn(); } }, armed: (ms) => [...timers.values()].some((x) => x.ms === ms), timer: (ms) => [...timers].filter(([, x]) => x.ms === ms).map(([id]) => id).join(),
    every: (ms) => [...repeats.values()].filter((x) => x.ms === ms).map((x) => x.fn()).length,
    here: (tor) => fs.existsSync(tor.opts.path),
    // Opens it, fetches some pieces, returns it.
    open: async (src, ...pieces) => { await torrent.add(src); const tor = f.last(); tor.ready(); tor.get(...pieces); return tor; } };
  return f;
}

test('the same magnet, written differently, gets the pieces, the file list and the folder back', async (t) => {
  const f = fixture(t), a = await f.open(magnet('a'), 0, 1); f.torrent.cancel();
  assert.equal(a.storeGone, false);
  await f.torrent.add('magnet:?dn=Other+name&xt=urn:btih:' + 'A'.repeat(40)); const b = f.last();
  assert.equal(b.opts.path, a.opts.path); assert.ok(b.bitfield.get(1)); assert.equal(b.bitfield.get(2), false);
  assert.equal(String(b.src), 'torrent file of ' + magnet('a'));
});

test('nothing fetched, nothing kept', async (t) => {
  const f = fixture(t), a = await f.open(magnet('a')); f.torrent.cancel();
  assert.equal(f.here(a), false);
});

test('a torrent that failed is started afresh', async (t) => {
  const f = fixture(t), a = await f.open(magnet('a'), 0); a.destroyed = true; a.emit('error', new Error('disk write failed'));
  assert.equal(f.here(a), false);
  await f.torrent.add(magnet('a')); assert.notEqual(f.last().opts.path, a.opts.path); assert.equal(f.last().opts.bitfield, undefined);
});

test('only the last torrent is kept, also when one replaces another without a stop', async (t) => {
  const f = fixture(t), a = await f.open(magnet('a'), 0), b = await f.open(magnet('b'), 0);
  assert.equal(f.here(a), false); f.torrent.cancel(); assert.equal(f.here(b), true);
  await f.open(magnet('a')); assert.equal(f.here(b), false);
});

test('a .torrent is recognised by its contents, not its name', async (t) => {
  const f = fixture(t), one = path.join(f.temp, 'film.torrent'), copy = path.join(f.temp, 'film (1).torrent');
  fs.writeFileSync(one, 'first'); fs.writeFileSync(copy, 'first');
  const a = await f.open(one, 0); f.torrent.cancel();
  const again = await f.open(copy); assert.equal(again.opts.path, a.opts.path); again.get(0); f.torrent.cancel();
  fs.writeFileSync(one, 'another film, saved under the same name');
  const other = await f.open(one); assert.notEqual(other.opts.path, a.opts.path); assert.equal(other.src, one); assert.equal(f.here(a), false);
});

test('a link is not trusted to give the same torrent twice', async (t) => {
  const f = fixture(t), a = await f.open('https://example.test/latest.torrent', 0); f.torrent.cancel();
  assert.equal(f.here(a), false);
});

test('with little disk space left the pieces go at once', async (t) => {
  const f = fixture(t), a = await f.open(magnet('a'), 0); f.disk.free = 9 * GB; f.torrent.cancel();
  assert.equal(f.here(a), false);
});

test('kept pieces make way before a torrent is refused for lack of space', async (t) => {
  const f = fixture(t), a = await f.open(magnet('a'), 0); f.torrent.cancel();
  Object.defineProperty(f.disk, 'free', { get: () => f.here(a) ? GB / 2 : 5 * GB });
  const later = fs.promises.rm; let background = 0; fs.promises.rm = async () => { background++; }; t.after(() => { fs.promises.rm = later; });
  await f.torrent.add(magnet('a')); assert.equal(background, 0, 'its space is needed before the check, not after');
  assert.deepEqual(f.errors(), []); assert.equal(f.added.length, 2); assert.equal(f.last().opts.bitfield, undefined);
});

test('a torrent stopped because the disk filled up gives its space back', async (t) => {
  const f = fixture(t), a = await f.open(magnet('a'), 0); f.disk.free = GB / 2; f.torrent.selectFile(0);
  assert.match(f.errors()[0], /low disk space/); assert.equal(f.here(a), false);
});

test('opened again while the first is still closing: neither loses the folder', async (t) => {
  const f = fixture(t, { slowClose: true }), a = await f.open(magnet('a'), 0, 1); f.torrent.cancel();
  const b = await f.open(magnet('a')); a.closed(); assert.equal(f.here(b), true);
  f.torrent.cancel(); await f.torrent.add(magnet('b')); assert.equal(f.here(b), true, 'its files are still open');
  b.closed(); assert.equal(f.here(b), false);
});

test('quitting leaves nothing, whether the last torrent had finished closing or not', async (t) => {
  for (const slowClose of [false, true]) {
    const f = fixture(t, { slowClose }), a = await f.open(magnet('a'), 0); f.torrent.cancel(); f.torrent.teardown(); if (slowClose) a.closed();
    assert.equal(f.every(5000), 0, 'and nothing goes on watching the disk');
    assert.equal(fs.existsSync(path.dirname(a.opts.path)), false);
  }
});

test('nobody sharing: an episode that opens from what is here plays on; one that does not open says so', async (t) => {
  const f = fixture(t), a = await f.open(magnet('a')); f.torrent.selectFile(0); a.get(0, 1, 2); f.torrent.cancel();
  await f.open(magnet('a')); f.torrent.selectFile(0); f.torrent.opened(f.url()); f.fire(STALL); assert.deepEqual(f.errors(), []);
  f.torrent.selectFile(1); f.fire(STALL); assert.match(f.errors()[0], /no seeders/);
});

test('an episode that is all here has no use for anyone sharing, whoever plays it', async (t) => {
  const f = fixture(t); await f.open(magnet('a'), 5, 6, 7, 8, 9); f.torrent.selectFile(1); f.torrent.cancel();
  const b = await f.open(magnet('a')); b.files[1].progress = 1; f.torrent.selectFile(1); // a DLNA TV took it before the Mac's player had it open
  f.fire(STALL); assert.deepEqual(f.errors(), []);
  f.torrent.selectFile(0); f.fire(STALL); assert.match(f.errors()[0], /no seeders/);
});

test('one new piece after opening again is enough to call the swarm alive', async (t) => {
  const f = fixture(t); await f.open(magnet('a'), 0); f.torrent.cancel();
  const b = await f.open(magnet('a')); f.torrent.selectFile(1); b.get(9); f.fire(STALL);
  assert.deepEqual(f.errors(), []);
});

const offer = (c) => ({ src: magnet(c), fileIndex: 0, positionSec: 0, durationSec: 0 });
test('a film fetched ahead that nobody opened is not kept, and does not push out the one that is', async (t) => {
  const f = fixture(t), a = await f.open(magnet('a'), 0); f.torrent.cancel();
  await f.torrent.prefetch(offer('b')); const b = f.last(); b.ready(); b.get(0); f.fire(NOT_TAKEN);
  assert.equal(f.here(b), false); assert.equal(f.here(a), true);
});

test('fetching ahead the film just closed uses its pieces, and not opening it keeps them', async (t) => {
  const f = fixture(t), a = await f.open(magnet('a'), 0); f.torrent.cancel();
  await f.torrent.prefetch(offer('a')); assert.equal(f.last().opts.path, a.opts.path); f.last().ready(); f.torrent.dropPrefetch();
  assert.equal(f.here(a), true); await f.torrent.add(magnet('a')); assert.ok(f.last().bitfield.get(0));
});

test('a film fetched ahead and then opened is kept like any other, and the one before it goes', async (t) => {
  const f = fixture(t), a = await f.open(magnet('a'), 0); f.torrent.cancel();
  await f.torrent.prefetch(offer('b')); const b = f.last(); b.ready(); b.get(0);
  await f.torrent.add(magnet('b')); assert.equal(f.added.length, 2, 'taken over, not added twice'); assert.equal(f.here(a), false);
  f.torrent.cancel(); assert.equal(f.here(b), true);
});

test('each episode picked has its own wait, and only its own opening ends it', async (t) => {
  const f = fixture(t), a = await f.open(magnet('a')); f.torrent.selectFile(0); a.get(0, 1, 2, 3, 4); f.torrent.cancel();
  await f.open(magnet('a')); f.torrent.selectFile(1); const before = f.timer(STALL);
  f.torrent.selectFile(0); assert.notEqual(f.timer(STALL), before, 'forty seconds of its own, not what is left'); const first = f.url(); f.torrent.opened(first);
  assert.equal(f.armed(STALL), false, 'the wait of the one that is not here would close the one being watched');
  f.torrent.selectFile(1); f.torrent.opened(first); assert.equal(f.armed(STALL), true, 'the player reports the old episode until it has the new one');
  f.torrent.opened(undefined); f.torrent.opened(null); assert.equal(f.armed(STALL), true);
  f.fire(STALL); assert.match(f.errors()[0], /no seeders/);
});

test('opened again and nobody sharing: until the film has opened it is said, and after that nothing closes it', async (t) => {
  const f = fixture(t), a = await f.open(magnet('a')); f.torrent.selectFile(0); a.get(0, 1, 2); f.torrent.cancel();
  // Its start is here, so the player has the file at once. But it wants the index at the end, and waits.
  await f.open(magnet('a')); f.torrent.selectFile(0); assert.ok(f.url());
  f.torrent.setPlayhead(0.1, 100); f.every(1000); f.fire(STALL); assert.match(f.errors()[0], /no seeders/);
  // Opened: it may run dry, end, be paused, or be on a TV that reports no position. None of that closes it.
  f.torrent.selectFile(0); f.torrent.opened(f.url());
  for (const at of [0.55, 0.99, 0]) { f.torrent.setPlayhead(at, 100); f.every(1000); assert.equal(f.armed(STALL), false, 'at ' + at); }
});

test('kept pieces are given back as soon as something else needs the disk', async (t) => {
  const f = fixture(t), a = await f.open(magnet('a'), 0); f.torrent.cancel();
  f.every(5000); assert.equal(f.here(a), true);
  f.disk.free = 9 * GB; assert.equal(f.every(5000), 1); assert.equal(f.here(a), false); assert.equal(f.every(5000), 0, 'nothing left to watch');
});

test('another link to the same torrent brings its own trackers and web seeds', async (t) => {
  const f = fixture(t); await f.open(magnet('a'), 0); f.torrent.cancel();
  await f.torrent.add(magnet('a') + '&tr=udp%3A%2F%2Fone.test%3A1&tr.2=udp%3A%2F%2Ftwo.test%3A2&ws=https%3A%2F%2Fseed.test%2Ff&tr=%E0%A4%A');
  assert.deepEqual([...f.last().opts.announce], ['udp://one.test:1', 'udp://two.test:2']); assert.deepEqual([...f.last().opts.urlList], ['https://seed.test/f']);
});

test('a torrent the library files under another hash than its link is not kept: nobody would recognise it', async (t) => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-odd-')), 'x.torrent'); fs.writeFileSync(file, 'odd'); t.after(() => fs.rmSync(path.dirname(file), { recursive: true, force: true }));
  for (const src of [magnet('a'), 'magnet:?xt=urn:btih:' + 'A'.repeat(32), file]) for (const odd of [true, false]) {
    const f = fixture(t), a = await f.open(src, 0); if (odd) a.infoHash = 'b'.repeat(40); f.torrent.cancel();
    assert.equal(f.here(a), !odd, String(src));
  }
});

test('a large film is removed beside the running app, not while it waits', async (t) => {
  const f = fixture(t), a = await f.open(magnet('a'), 0); f.torrent.cancel();
  const slow = fs.promises.rm; let removed = null, finish; fs.promises.rm = (p, o) => { removed = p; return new Promise((r) => { finish = () => { const done = slow(p, o); r(done); return done; }; }); };
  t.after(() => { fs.promises.rm = slow; });
  await f.torrent.add(magnet('b')); assert.equal(f.here(a), false, 'gone from its place at once');
  assert.ok(removed && fs.existsSync(removed), 'the files go in the background'); await finish(); assert.equal(fs.existsSync(removed), false);
});
