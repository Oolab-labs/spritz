'use strict';
// rendererReady was set on 'renderer:ready' and cleared only when the window closed. A page reload in the
// same window (Cmd+R with DevTools open, or a reload after the render process died) left it true while the
// new page had no 'open-source' listener yet, so a Finder file, magnet or spritz: URL opened in that gap was
// sent into nothing instead of queued for the new page's renderer:ready.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { isAllowedNavigation } = require('../src/main/nav-guard');
const source = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

const INDEX_HTML = '/app/src/renderer/index.html';
const INDEX_URL = 'file:///app/src/renderer/index.html';

function harness() {
  const appHandlers = {}, ipcHandlers = {}, wcHandlers = {};
  const delivered = [];
  const page = { up: false }; // a page's listeners exist only after its preload has run
  const wc = {
    on: (ev, fn) => { wcHandlers[ev] = fn; },
    setWindowOpenHandler() {},
    session: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {} },
    // A message sent before the page's preload listeners exist is dropped, as Electron does.
    send: (channel, payload) => { if (page.up) delivered.push({ channel, payload }); }
  };
  const win = { webContents: wc, isDestroyed: () => false, isMinimized: () => false, restore() {}, focus() {}, on() {} };
  const ctx = {
    app: { setAsDefaultProtocolClient() {}, on: (ev, fn) => { appHandlers[ev] = fn; }, isReady: () => true },
    ipcMain: { on: (ch, fn) => { ipcHandlers[ch] = fn; } },
    mainWindow: win, isAllowedNavigation, INDEX_HTML, console: { warn() {} }
  };
  vm.createContext(ctx);
  vm.runInContext([
    slice('let pendingOpen = null, rendererReady = false;', "\n  app.on('second-instance'"),
    slice('function send(channel, payload) {', '\n  }\n') + '\n}',
    // The webContents handlers createMainWindow installs on the window's page.
    slice('const wc = mainWindow.webContents;', '// The preload can admit')
  ].join('\n'), ctx);
  const ready = () => { page.up = true; ipcHandlers['renderer:ready'](); };
  const navigate = (url, { isMainFrame = true, isSameDocument = false } = {}) => {
    const blocked = { prevented: false };
    // Electron raises did-start-navigation before the will-navigate throttle gets a chance to refuse it.
    if (wcHandlers['did-start-navigation']) wcHandlers['did-start-navigation']({ url, isMainFrame, isSameDocument });
    if (!isSameDocument && isMainFrame) wcHandlers['will-navigate']({ preventDefault: () => { blocked.prevented = true; } }, url);
    if (!blocked.prevented && isMainFrame && !isSameDocument) page.up = false; // the old page is gone
    return !blocked.prevented;
  };
  const crash = () => { page.up = false; if (wcHandlers['render-process-gone']) wcHandlers['render-process-gone']({}, { reason: 'crashed' }); };
  const openFile = (p) => appHandlers['open-file']({ preventDefault() {} }, p);
  return { delivered, ready, navigate, crash, openFile };
}

test('a file opened while the page is reloading is queued for the new page', () => {
  const h = harness();
  h.ready();
  assert.equal(h.navigate(INDEX_URL), true, 'a reload of our own document is allowed');
  h.openFile('/Movies/film.mkv');
  assert.deepEqual(h.delivered, [], 'nothing can receive it yet');
  h.ready();
  assert.deepEqual(h.delivered.map((d) => [d.channel, d.payload.src]), [['open-source', '/Movies/film.mkv']]);
});

test('a file opened after the render process died is queued for the page that replaces it', () => {
  const h = harness();
  h.ready();
  h.crash();
  h.openFile('/Movies/film.mkv');
  h.navigate(INDEX_URL); // reloaded
  h.ready();
  assert.deepEqual(h.delivered.map((d) => d.payload.src), ['/Movies/film.mkv']);
});

test('a refused navigation leaves the live page ready', () => {
  const h = harness();
  h.ready();
  assert.equal(h.navigate('https://example.com/'), false);
  assert.equal(h.navigate('file:///etc/passwd'), false);
  h.openFile('/Movies/film.mkv');
  assert.deepEqual(h.delivered.map((d) => d.payload.src), ['/Movies/film.mkv'], 'the page never went away');
});

test('same-document and subframe navigations leave the page ready', () => {
  const h = harness();
  h.ready();
  h.navigate(INDEX_URL + '#x', { isSameDocument: true });
  h.navigate(INDEX_URL, { isMainFrame: false });
  h.openFile('/Movies/film.mkv');
  assert.deepEqual(h.delivered.map((d) => d.payload.src), ['/Movies/film.mkv']);
});
