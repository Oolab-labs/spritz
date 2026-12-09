'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

// Float on Top and the mini player share one always-on-top flag. Leaving the mini player always called
// setFloat(false), so a Float on Top the person had turned on before entering mini was silently dropped.
// And the window 'closed' handler reset mini but not onTop: after closing in mini mode and reopening from
// the Dock, onTop stayed true on a window that was not on top, so the first Cmd+Shift+T did nothing visible.
// These run the real createMainWindow and float/mini handlers from main.js against a fake BrowserWindow.
const MAIN = path.join(__dirname, '../src/main/main.js');
const src = fs.readFileSync(MAIN, 'utf8');

function slice(startMarker, endMarker) {
  const start = src.indexOf(startMarker);
  assert.ok(start >= 0, 'could not find ' + startMarker);
  const end = src.indexOf(endMarker, start);
  assert.ok(end > start, 'could not find the end of ' + startMarker);
  return src.slice(start, end);
}

function harness() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-float-'));
  const ipc = {};

  class FakeWindow {
    constructor(opts) {
      this.handlers = {};
      this.bounds = { x: 0, y: 0, width: opts.width, height: opts.height };
      this.onTop = false;   // a new BrowserWindow is never always-on-top
      this.destroyed = false;
      this.webContents = { on() {}, setWindowOpenHandler() {}, session: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {} } };
    }
    on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); }
    once(ev, fn) { this.on(ev, fn); }
    emit(ev) { (this.handlers[ev] || []).forEach((fn) => fn({ preventDefault() {} })); }
    loadFile() {}
    show() {}
    isDestroyed() { return this.destroyed; }
    getBounds() { return { ...this.bounds }; }
    getNormalBounds() { return { ...this.bounds }; }
    setMinimumSize() {}
    isFullScreen() { return false; }
    center() {}
    setSize(w, h) { this.bounds.width = w; this.bounds.height = h; }
    setBounds(b) { this.bounds = { ...this.bounds, ...b }; }
    setAlwaysOnTop(v) { this.onTop = !!v; }
    close() { this.emit('close'); this.destroyed = true; this.emit('closed'); }
  }

  const ctx = {
    require: require('module').createRequire(MAIN), __dirname: path.dirname(MAIN), path, console: { log() {}, warn() {}, error() {} },
    app: { getPath: () => dir }, screen: { getAllDisplays: () => [{ workArea: { x: 0, y: 25, width: 1440, height: 875 } }] },
    BrowserWindow: FakeWindow, ipcMain: { on: (ch, fn) => { ipc[ch] = fn; } },
    isAllowedNavigation: () => true, attachPlayer() {}, send() {},
    mpvAddon: null, torrent: { teardown() {}, cancel() {} }, receivers: null, lan: { teardown() {} }, cast: { teardown() {} }, dlna: { teardown() {} },
    mainWindow: null, psbId: -1,
    setTimeout: () => 0, clearTimeout() {}
  };
  vm.createContext(ctx);
  const code = slice('  function createMainWindow() {', '\n  function send(') + '\n'
    + slice('  // Float-on-top + mini-player', "  ipcMain.on('window:close'")
    + '\nthis.createMainWindow = createMainWindow;';
  vm.runInContext(code, ctx);
  return { ctx, ipc, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('leaving the mini player keeps a Float on Top that was on before it', () => {
  const h = harness();
  try {
    h.ctx.createMainWindow();
    h.ipc['window:toggleFloat']();
    assert.strictEqual(h.ctx.mainWindow.onTop, true);
    h.ipc['window:toggleMini']();
    h.ipc['window:toggleMini']();
    assert.strictEqual(h.ctx.mainWindow.onTop, true, 'Float on Top was dropped by leaving the mini player');
    h.ipc['window:toggleFloat']();
    assert.strictEqual(h.ctx.mainWindow.onTop, false, 'one press must turn the restored Float on Top off');
  } finally { h.cleanup(); }
});

test('leaving the mini player with Float on Top off leaves the window normal', () => {
  const h = harness();
  try {
    h.ctx.createMainWindow();
    h.ipc['window:toggleMini']();
    assert.strictEqual(h.ctx.mainWindow.onTop, true);
    h.ipc['window:toggleMini']();
    assert.strictEqual(h.ctx.mainWindow.onTop, false);
  } finally { h.cleanup(); }
});

test('after closing in mini mode, the first Float on Top press on the reopened window floats it', () => {
  const h = harness();
  try {
    h.ctx.createMainWindow();
    h.ipc['window:toggleMini']();
    h.ctx.mainWindow.close();
    h.ctx.createMainWindow();   // Dock activate
    assert.strictEqual(h.ctx.mainWindow.onTop, false);
    h.ipc['window:toggleFloat']();
    assert.strictEqual(h.ctx.mainWindow.onTop, true, 'first press did nothing: onTop outlived the closed window');
  } finally { h.cleanup(); }
});

test('after closing with Float on Top on, the reopened window is normal and one press floats it', () => {
  const h = harness();
  try {
    h.ctx.createMainWindow();
    h.ipc['window:toggleFloat']();
    h.ctx.mainWindow.close();
    h.ctx.createMainWindow();
    h.ipc['window:toggleFloat']();
    assert.strictEqual(h.ctx.mainWindow.onTop, true);
  } finally { h.cleanup(); }
});
