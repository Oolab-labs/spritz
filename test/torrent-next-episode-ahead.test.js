'use strict';
// Changing episode in a season pack took 8 to 32 s (22 December, on the TV), most of it waiting for the next file's first
// pieces and for its index, which sits at the very end. Meanwhile the torrent had been idle for half an hour: the episode
// on screen was complete 3 to 5 minutes after it was picked. So once the current episode is all here, fetch the start and
// the end of the next one, and nothing more. Off by default: a switch in Settings (as "Get ready for Resume on the TV" is).
// Runs the real torrent.js over a stand-in webtorrent client, and the real window, bridge and main.js code around it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const { createRequire } = require('module');
const { EventEmitter } = require('events');
const { macWindow } = require('./helpers/mac-window');
const filename = path.join(__dirname, '../src/main/torrent.js');
const localRequire = createRequire(filename), source = fs.readFileSync(filename, 'utf8');
const MiB = 1024 ** 2, GiB = 1024 ** 3, PIECE = 4 * MiB, PER = 400; // three episodes of 400 pieces: 1.6 GB each

async function pack(t, opts = {}) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-ahead-test-')), ticks = []; let tor, count = 3;
  class Client extends EventEmitter {
    add(src, o, ready) {
      tor = Object.assign(new EventEmitter(), { infoHash: 'aaaa', downloaded: 1, numPeers: 3, pieceLength: PIECE, pieces: new Array(3 * PER),
        bitfield: { get: () => true }, downloadSpeed: 0, wanted: [], critical() {}, select(a, b) { tor.wanted.push([a, b]); },
        deselect() { tor.wanted.length = 0; }, destroy(_o, cb) { if (cb) cb(); } });
      tor.files = [0, 1, 2].slice(0, count).map((i) => ({ name: 'E0' + (i + 1) + '.mkv', path: 'E0' + (i + 1) + '.mkv', length: PER * PIECE, offset: i * PER * PIECE,
        _startPiece: i * PER, _endPiece: (i + 1) * PER - 1, progress: 0, select() {}, deselect() {} }));
      setImmediate(() => ready(tor)); return tor;
    }
    createServer() { const s = new EventEmitter(); s.listening = true; s.listen = () => {}; s.address = () => ({ port: 1 }); return { server: s, opts: {}, wrapRequest() {}, close() {} }; }
    destroy() {}
  }
  const ctx = { module: { exports: {} }, Date, Buffer, process: { env: {} }, console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout,
    require: (n) => n === 'electron' ? { app: { getPath: () => temp } } : localRequire(n),
    setInterval: (fn) => ticks.push(fn), clearInterval: (i) => { ticks[i - 1] = () => {}; } };
  vm.runInNewContext(source, ctx, { filename });
  const engine = ctx.module.exports(() => {}, Object.assign({ loadWebTorrent: async () => ({ default: Client }), diskFreeBytes: () => 100 * GiB, mayFetchAhead: () => true }, opts));
  t.after(() => { engine.teardown(); fs.rmSync(temp, { recursive: true, force: true }); });
  const add = async (n) => { count = n; await engine.add('magnet:?xt=urn:btih:' + String(n).repeat(40)); await new Promise((r) => setImmediate(() => setImmediate(r))); };
  await add(3);
  if (opts.long !== null) engine.setPlayhead(0.5, opts.long || 2400);
  return { engine, add, get files() { return tor.files; }, wanted: () => tor.wanted, tick: () => ticks.forEach((f) => f()) };
}
const START2 = [400, 409], END2 = [799, 799]; // the first minute, a fortieth of a 40-minute episode; and the last 4 MiB
const sorted = (l) => l.slice().sort((a, b) => a[0] - b[0]);

test('while the current episode is still downloading, nothing is taken from it', async (t) => {
  const p = await pack(t); p.engine.selectFile(0, 1);
  p.files[0].progress = 0.99; p.tick();
  assert.deepEqual(p.wanted(), []);
});

test('once it is all here: the start and the end of the next episode, once, and nothing after that', async (t) => {
  const p = await pack(t); p.engine.selectFile(0, 1);
  p.files[0].progress = 1; p.tick();
  assert.deepEqual(sorted(p.wanted()), [START2, END2]);
  p.tick(); p.tick();
  assert.equal(p.wanted().length, 2, 'asked for once');
});

test('the first minute goes by the length of the episode playing; not known: 45 minutes', async (t) => {
  for (const [long, to] of [[1200, 419], [7200, 403], [40, 799], [null, 408]]) {
    const p = await pack(t, { long }); p.engine.selectFile(0, 1); p.files[0].progress = 1; p.tick();
    assert.deepEqual(sorted(p.wanted())[0], [400, to], String(long));
  }
});

test('no next episode known (the last one, or a shuffled queue): nothing', async (t) => {
  for (const next of [undefined, null, -1, 7, 0]) {
    const p = await pack(t); p.engine.selectFile(0, next); p.files[0].progress = 1; p.tick();
    assert.deepEqual(p.wanted(), [], String(next));
  }
});

test('a next episode that is already here is left alone', async (t) => {
  const p = await pack(t); p.engine.selectFile(0, 1); p.files[0].progress = p.files[1].progress = 1; p.tick();
  assert.deepEqual(p.wanted(), []);
});

test('picking another episode: what was fetched ahead is no longer wanted, and the one after it comes next', async (t) => {
  const p = await pack(t); p.engine.selectFile(0, 1); p.files[0].progress = 1; p.tick();
  p.engine.selectFile(1, 2);
  assert.deepEqual(p.wanted(), [], 'the new episode has the whole line');
  p.tick(); assert.deepEqual(p.wanted(), []);
  p.files[1].progress = 1; p.tick();
  assert.deepEqual(sorted(p.wanted()), [[800, 809], [1199, 1199]]);
});

test('a single film opened after a pack: nothing is fetched for the pack that is gone', async (t) => {
  const p = await pack(t); p.engine.selectFile(0, 1); await p.add(1);
  p.files[0].progress = 1; p.tick();
  assert.deepEqual(p.wanted(), []);
});

test('not when the disk is nearly full, and quietly', async (t) => {
  const p = await pack(t, { diskFreeBytes: () => 2 * GiB }); p.engine.selectFile(0, 1); p.files[0].progress = 1; p.tick();
  assert.deepEqual(p.wanted(), []);
});

test('off unless allowed; allowed while an episode is on, it starts right away', async (t) => {
  let may = false; const p = await pack(t, { mayFetchAhead: () => may }); p.engine.selectFile(0, 1); p.files[0].progress = 1; p.tick();
  assert.deepEqual(p.wanted(), []);
  may = true; p.tick();
  assert.deepEqual(sorted(p.wanted()), [START2, END2]);
  const silent = await pack(t, { mayFetchAhead: undefined }); silent.engine.selectFile(0, 1); silent.files[0].progress = 1; silent.tick();
  assert.deepEqual(silent.wanted(), []);
});

// The rest of the way: Settings and the window, the bridge, and main.js, which says whether fetching ahead is allowed.
const read = (f) => fs.readFileSync(path.join(__dirname, '../src', f), 'utf8');
async function openWindow() { const m = macWindow({ 'history.recents': () => [], 'receiver.list': () => [], 'receiver.pending': () => [], 'vpnStatus': () => ({ active: false }) }); await m.settle(); return m; }
async function windowPick(index, more = '') {
  const m = await openWindow(); m.run("routeSource('magnet:?xt=urn:btih:abc&dn=Show')"); await m.settle();
  await m.emit('torrent.onMetadata', { files: [0, 2, 4].map((i) => ({ index: i, name: 'Show.S01E0' + (i + 1) + '.mkv', length: 1e9, playable: true })) });
  m.run(more + ';selectTorrentFile(' + index + ')'); await m.settle();
  return m.calls('torrent.selectFile').pop();
}
function bridge() {
  const sent = []; let api;
  vm.runInNewContext(read('preload/preload.js'), { console, process: { platform: 'darwin', argv: [], env: {} }, window: { addEventListener() {} }, require: () => ({ webUtils: {}, webFrame: {},
    contextBridge: { exposeInMainWorld: (_n, a) => { if (a && a.torrent) api = a; } }, ipcRenderer: { send: (...a) => sent.push(JSON.parse(JSON.stringify(a))), invoke() {}, on() {}, removeListener() {} } }) });
  return { api, sent };
}
function mainProcess(vpn = false) {
  const js = read('main/main.js'), at = js.indexOf('  let resumePrefetch = '), on = {}, picked = [];
  const ctx = { ipcMain: { on: (name, fn) => { on[name] = fn; } }, vpnStatus: () => ({ active: vpn }), notYetCastable() {}, torrent: { dropPrefetch() {}, selectFile: (...a) => picked.push(a) } };
  vm.runInNewContext(js.slice(at, js.indexOf('\n  });\n', at) + 7) + js.match(/\n  ipcMain\.on\('torrent:selectFile'[^\n]*/)[0] +
    '\nthis.may = (' + js.match(/require\('\.\/torrent'\)\(torrentSend, (\{[^\n]*\})\);/)[1] + ').mayFetchAhead;', ctx);
  return { may: () => ctx.may(), hear: ([name, payload]) => on[name](null, payload), picked };
}

test('the window names the episode after the one picked', async () => {
  assert.deepEqual(await windowPick(0), [0, 2]);
  assert.deepEqual(await windowPick(2), [2, 4]);
  assert.deepEqual(await windowPick(4), [4, null], 'the last one');
  assert.deepEqual(await windowPick(0, 'settings.shuffle = true'), [0, null], 'a shuffled queue decides later');
  assert.deepEqual(await windowPick(0, "settings.repeat = 'one'"), [0, null], 'the same one again');
});

test('the switch in Settings is off at first; turned on, it is kept and reaches the engine', async () => {
  const m = await openWindow(), last = () => m.calls('torrent.prefetchSetting').pop();
  m.run('openSettings()'); const box = m.el('set-nextahead');
  assert.equal(box.checked, false); assert.deepEqual(last(), [false, false, false]);
  box.checked = true; box.dispatchEvent({ type: 'change' }); await m.settle();
  assert.deepEqual(last(), [false, false, true]);
  assert.equal(JSON.parse(m.w.localStorage.getItem('spritz-settings')).nextEpisodeAhead, true);
  box.checked = false; m.run('openSettings()'); assert.equal(box.checked, true, 'Settings shows it on the next time');
  const b = bridge(), main = mainProcess();
  assert.equal(main.may(), false, 'off until the window says so');
  b.api.torrent.prefetchSetting(...last()); main.hear(b.sent.pop());
  assert.equal(main.may(), true);
  b.api.torrent.selectFile(4, 9); main.hear(b.sent.pop());
  assert.deepEqual(main.picked, [[4, 9]]);
});

test('"Get ready for Resume on the TV" does not turn it on, and "Only torrent over VPN" holds it back', () => {
  const b = bridge(), told = (...a) => { b.api.torrent.prefetchSetting(...a); return b.sent.pop(); };
  const open = mainProcess(false), vpn = mainProcess(true);
  open.hear(told(true, false, false)); assert.equal(open.may(), false);
  open.hear(told(false, true, true)); assert.equal(open.may(), false, 'no VPN');
  vpn.hear(told(false, true, true)); assert.equal(vpn.may(), true);
});
