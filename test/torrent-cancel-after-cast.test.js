'use strict';
// Opening a local file or URL while a torrent was being CAST left that torrent downloading until quit.
// routeSource sends torrent:cancel when a non-torrent source replaces an active torrent, but main refuses
// torrent:cancel while a cast is live (the AirPlay handoff stops mpv, the renderer goes home and asks to
// cancel the very stream the TV is reading). The new source's player:load then ended the cast, and nothing
// cancelled the torrent afterwards: it kept pulling bandwidth and disk though the renderer ignored it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function fixture(engine) {
  const handlers = {}, cleanup = [];
  const ctx = {
    castEngine: engine, castMkv: null, apAddon: null,
    ipcMain: { on: (name, fn) => { handlers[name] = fn; } },
    isCasting: () => ['airplay', 'chromecast', 'dlna'].includes(ctx.castEngine),
    isTorrentSource: require('../src/main/receiver-playhead').isTorrentSource,
    setEngine: (e) => { ctx.castEngine = e; }, cancelDrop() {}, stopDlnaPoll() {}, send() {}, castLog() {},
    invalidateLoad() {}, setCastable() {},
    cast: { stop() {} }, dlna: { stop() {} },
    lan: { cancelActive: () => cleanup.push('lan') },
    torrent: { cancel: () => cleanup.push('torrent'), add: () => cleanup.push('add'), selectFile() {} }
  };
  vm.createContext(ctx);
  vm.runInContext(slice('  function endCastsForNewSource(', '\n  // ---- player control input') +
    slice('  // ---- torrent ----', '  // ---- dialogs / window / power'), ctx);
  return { ctx, handlers, cleanup };
}
const torrentUrl = 'http://127.0.0.1:1234/webtorrent/a/movie.mkv';

for (const engine of ['airplay', 'chromecast', 'dlna']) {
  test(`a file opened over a ${engine} cast of a torrent cancels the torrent once the cast ends`, () => {
    const f = fixture(engine);
    f.handlers['torrent:cancel']();              // routeSource: refused, the TV is still reading it
    assert.ok(!f.cleanup.includes('torrent'));
    vm.runInContext('endCastsForNewSource("/Users/me/film.mp4")', f.ctx); // player:load of the new file
    assert.equal(f.ctx.castEngine, 'mpv');
    assert.equal(f.cleanup.filter((c) => c === 'torrent').length, 1);
  });
}

test('the refused cancel still protects the stream while the cast continues', () => {
  const f = fixture('airplay');
  f.handlers['torrent:cancel']();              // the AirPlay handoff sends the renderer home
  assert.deepEqual(f.cleanup, []);
});

test('a new torrent replacing the cast one is not cancelled by the earlier refused request', () => {
  const f = fixture('airplay');
  f.handlers['torrent:cancel']();
  f.handlers['torrent:add'](null, { src: 'magnet:?xt=urn:btih:new' });
  vm.runInContext('endCastsForNewSource("' + torrentUrl + '")', f.ctx);
  vm.runInContext('endCastsForNewSource("/Users/me/later.mp4")', f.ctx);
  assert.deepEqual(f.cleanup.filter((c) => c === 'torrent'), []);
});

test('reloading the cast torrent locally does not cancel it', () => {
  const f = fixture('chromecast');
  f.handlers['torrent:cancel']();
  vm.runInContext('endCastsForNewSource("' + torrentUrl + '")', f.ctx);
  assert.ok(!f.cleanup.includes('torrent'));
});

test('a source change with no refused cancel leaves the torrent alone', () => {
  const f = fixture('dlna');
  vm.runInContext('endCastsForNewSource("/Users/me/film.mp4")', f.ctx);
  assert.ok(!f.cleanup.includes('torrent'));
});
