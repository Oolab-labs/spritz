'use strict';
// On macOS Spritz keeps running after its window is closed. A video double-clicked in Finder, a magnet link
// or a spritz: URL opened then was lost: rendererReady stayed true from the closed window, so openSource sent
// 'open-source' straight to a window that no longer existed (send() is a no-op with mainWindow null), nothing
// was queued, and no window was opened. A window made later by a dock click came up on the home screen.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function harness({ ready = true } = {}) {
  const appHandlers = {}, ipcHandlers = {};
  const delivered = []; // what a renderer that has said it is ready actually receives
  let windows = 0;
  const makeWin = () => {
    const handlers = {};
    const win = { id: ++windows, rendererUp: false,
      on: (ev, fn) => { handlers[ev] = fn; }, emit: (ev) => handlers[ev] && handlers[ev](),
      isDestroyed: () => false, isMinimized: () => false, restore() {}, focus() {},
      // A message sent before the page's preload listeners exist is dropped, as Electron does.
      webContents: { send: (channel, payload) => { if (win.rendererUp) delivered.push({ win: win.id, channel, payload }); } } };
    return win;
  };
  const ctx = {
    app: { setAsDefaultProtocolClient() {}, on: (ev, fn) => { appHandlers[ev] = fn; }, isReady: () => ctx.isReadyFlag },
    ipcMain: { on: (ch, fn) => { ipcHandlers[ch] = fn; } },
    isReadyFlag: ready, mainWindow: null, mini: false, prevBounds: null, psbId: -1, makeWin,
    mpvAddon: null, torrent: { teardown() {} }, receivers: null, lan: { teardown() {} }, cast: { teardown() {} }, dlna: { teardown() {} }
  };
  vm.createContext(ctx);
  vm.runInContext([
    slice('let pendingOpen = null, rendererReady = false;', "\n  app.on('second-instance'"),
    slice('function send(channel, payload) {', '\n  }\n') + '\n}',
    'function createMainWindow() { mainWindow = makeWin();',
    slice("mainWindow.on('closed', () => {", '\n  }\n\n  function send('),
    '}'
  ].join('\n'), ctx);
  const rendererReady = () => { ctx.mainWindow.rendererUp = true; ipcHandlers['renderer:ready'](); };
  const openFile = (p) => appHandlers['open-file']({ preventDefault() {} }, p);
  const openUrl = (u) => appHandlers['open-url']({ preventDefault() {} }, u);
  return { ctx, delivered, rendererReady, openFile, openUrl, windows: () => windows };
}

test('a file opened from Finder after the window was closed opens a window and plays', () => {
  const h = harness();
  vm.runInContext('createMainWindow()', h.ctx);
  h.rendererReady();
  h.ctx.mainWindow.emit('closed');
  assert.equal(h.ctx.mainWindow, null);

  h.openFile('/Movies/film.mkv');
  assert.equal(h.windows(), 2, 'a window is opened for the file');
  h.rendererReady();
  assert.deepEqual(h.delivered.map((d) => [d.win, d.channel, d.payload.src]), [[2, 'open-source', '/Movies/film.mkv']]);
});

test('a magnet clicked after the window was closed reaches the new window', () => {
  const h = harness();
  vm.runInContext('createMainWindow()', h.ctx);
  h.rendererReady();
  h.ctx.mainWindow.emit('closed');

  h.openUrl('magnet:?xt=urn:btih:abc');
  h.rendererReady();
  assert.deepEqual(h.delivered.map((d) => d.payload.src), ['magnet:?xt=urn:btih:abc']);
});

test('a window re-made by a dock click waits for its renderer before taking an open', () => {
  const h = harness();
  vm.runInContext('createMainWindow()', h.ctx);
  h.rendererReady();
  h.ctx.mainWindow.emit('closed');

  vm.runInContext('createMainWindow()', h.ctx); // 'activate' got there first
  h.openFile('/Movies/film.mkv');
  assert.equal(h.windows(), 2, 'the existing window is used, not a second one');
  h.rendererReady();
  assert.deepEqual(h.delivered.map((d) => d.payload.src), ['/Movies/film.mkv']);
});

test('an open that arrives before the app is ready is queued, not given a window early', () => {
  const h = harness({ ready: false });
  h.openFile('/Movies/film.mkv');
  assert.equal(h.windows(), 0, 'BrowserWindow cannot be made before app ready');
  h.ctx.isReadyFlag = true;
  vm.runInContext('createMainWindow()', h.ctx); // whenReady
  h.rendererReady();
  assert.deepEqual(h.delivered.map((d) => d.payload.src), ['/Movies/film.mkv']);
});

test('with the window open, a source goes straight to the ready renderer', () => {
  const h = harness();
  vm.runInContext('createMainWindow()', h.ctx);
  h.rendererReady();
  h.openFile('/Movies/film.mkv');
  assert.equal(h.windows(), 1);
  assert.deepEqual(h.delivered.map((d) => d.payload.src), ['/Movies/film.mkv']);
});
