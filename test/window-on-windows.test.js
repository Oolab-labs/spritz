'use strict';
// The window on Windows. Its window is transparent, and for a transparent window Electron 45 has no real full
// screen or maximize there: it sets the window's bounds (the display's, or its work area), keeps ONE frame to
// go back to for both, and isFullScreen() goes on answering false (shell/browser/native_window_views.cc,
// SetFullScreen / Maximize / IsMaximized). main.js asked isFullScreen() before every toggle, so on Windows
// full screen could be entered and never left.
// These run main.js's own createMainWindow, menu and window handlers against two stand-ins: a window that does
// what Electron does on Windows, and one that does what it does on the Mac (which must be exactly as before).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const MAIN = path.join(__dirname, '../src/main/main.js');
const src = fs.readFileSync(MAIN, 'utf8');
const slice = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return src.slice(a, b); };

const DISPLAY = { bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const NORMAL = { x: 200, y: 120, width: 1000, height: 600 };
const same = (a, b) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

class Win {
  constructor(opts) {
    this.handlers = {}; this.calls = []; this.destroyed = false;
    this.bounds = { x: opts.x == null ? 0 : opts.x, y: opts.y == null ? 0 : opts.y, width: opts.width, height: opts.height };
    this.restoreFrame = { x: 0, y: 0, width: 0, height: 0 }; // Electron's restore_bounds_: empty until something sets it
    this.webContents = { on() {}, setWindowOpenHandler() {}, session: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {} } };
  }
  on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); }
  once(ev, fn) { this.on(ev, fn); }
  emit(ev) { (this.handlers[ev] || []).forEach((fn) => fn({ preventDefault() {} })); }
  loadFile() {} show() {} center() { this.calls.push(['center']); } setAlwaysOnTop() {}
  isDestroyed() { return this.destroyed; }
  getBounds() { return { ...this.bounds }; }
  getPosition() { return [this.bounds.x, this.bounds.y]; }
  getSize() { return [this.bounds.width, this.bounds.height]; }
  place(b) { this.bounds = { ...this.bounds, ...b }; this.emit('resize'); this.emit('move'); }
  setBounds(b) { this.calls.push(['setBounds', { ...b }]); this.place(b); }
  setSize(width, height) { this.calls.push(['setSize', width, height]); this.place({ width, height }); }
  setPosition(x, y) { this.calls.push(['setPosition', x, y]); this.place({ x, y }); }
  close() { this.emit('close'); this.destroyed = true; this.emit('closed'); }
}
// Electron 45 on Windows, transparent window: everything by bounds, one frame to go back to.
class WindowsWin extends Win {
  setFullScreen(on) {
    this.calls.push(['setFullScreen', on]);
    if (on) { this.restoreFrame = this.getBounds(); this.place(DISPLAY.bounds); } else this.place(this.restoreFrame);
    this.emit(on ? 'enter-full-screen' : 'leave-full-screen');
  }
  isFullScreen() { return false; }
  maximize() { this.restoreFrame = this.getBounds(); this.place(DISPLAY.workArea); this.emit('maximize'); }
  unmaximize() { if (!this.isMaximized()) return; this.place(this.restoreFrame); this.emit('unmaximize'); }
  isMaximized() { return same(this.bounds, DISPLAY.workArea); }
  getNormalBounds() { return this.isMaximized() ? { ...this.restoreFrame } : { ...this.bounds }; }
}
// The Mac: a real full screen that the window reports, and its normal frame known all along.
class MacWin extends Win {
  setFullScreen(on) { this.calls.push(['setFullScreen', on]); if (on === !!this.fs) return; if (on) this.normal = this.getBounds(); this.fs = on; this.bounds = on ? { ...DISPLAY.bounds } : { ...this.normal }; this.emit(on ? 'enter-full-screen' : 'leave-full-screen'); }
  isFullScreen() { return !!this.fs; }
  maximize() { this.normal = this.getBounds(); this.zoomed = true; this.place(DISPLAY.workArea); this.emit('maximize'); }
  unmaximize() { if (!this.zoomed) return; this.zoomed = false; this.place(this.normal); this.emit('unmaximize'); }
  isMaximized() { return !!this.zoomed && !this.fs; }
  getNormalBounds() { return this.fs || this.zoomed ? { ...this.normal } : { ...this.bounds }; }
}

function app(platform) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-win-'));
  fs.writeFileSync(path.join(dir, 'window-state.json'), JSON.stringify(NORMAL));
  const ipc = {}, sent = [], popups = [], timers = new Map();
  let nextTimer = 1, menu = null;
  const ctx = {
    require: require('module').createRequire(MAIN), __dirname: path.dirname(MAIN), path, fs, console: { log() {}, warn() {}, error() {} },
    process: { platform, env: {}, resourcesPath: path.join(dir, 'resources') },
    app: { getPath: () => dir, getVersion: () => '2.0.0', isPackaged: true }, screen: { getAllDisplays: () => [DISPLAY] },
    BrowserWindow: platform === 'win32' ? WindowsWin : MacWin, ipcMain: { on: (ch, fn) => { ipc[ch] = fn; }, handle() {} },
    // What main.js hands over is made in its own sandbox: copied here, so that it compares with what a test writes.
    Menu: { buildFromTemplate: (template) => ({ template, popup: (o) => popups.push({ ...o }) }), setApplicationMenu: (m) => { menu = m; }, getApplicationMenu: () => menu },
    shell: {}, checkForUpdates() {}, isAllowedNavigation: () => true, attachPlayer() {},
    send: (channel, payload) => sent.push([channel, payload === undefined ? undefined : JSON.parse(JSON.stringify(payload))]),
    mpvAddon: null, torrent: { teardown() {}, cancel() {} }, receivers: null, lan: { teardown() {} }, cast: { teardown() {} }, dlna: { teardown() {} },
    mainWindow: null, psbId: -1,
    setTimeout: (fn) => { const id = nextTimer++; timers.set(id, fn); return id; }, clearTimeout: (id) => { timers.delete(id); }
  };
  vm.createContext(ctx);
  vm.runInContext(slice('  function createMainWindow() {', '\n  function send(') + '\n' +
    slice('  function buildMenu() {', '  // Attach the native video surface') +
    slice("  ipcMain.on('window:toggleFullScreen'", "  ipcMain.on('window:setTitle'") +
    '\nthis.createMainWindow = createMainWindow; this.buildMenu = buildMenu; this.state = () => ({ fullScreenKept, maximizedFrom, mini });', ctx);
  ctx.buildMenu(); ctx.createMainWindow();
  const items = () => menu.template.flatMap((m) => (m.submenu || []).map((i) => ({ menu: m.label || m.role, ...i })));
  return {
    ctx, ipc, sent, popups, get win() { return ctx.mainWindow; }, state: () => ctx.state(), items,
    label: (re) => (items().find((i) => re.test(i.label || '')) || {}).label,
    // The debounced save of the window's size and place, run now.
    settle: () => { const fns = [...timers.values()]; timers.clear(); fns.forEach((fn) => fn()); },
    saved: () => JSON.parse(fs.readFileSync(path.join(dir, 'window-state.json'), 'utf8')),
    says: (channel) => sent.filter((s) => s[0] === channel).map((s) => s[1]),
    end: () => fs.rmSync(dir, { recursive: true, force: true })
  };
}
const windows = (t) => { const a = app('win32'); t.after(a.end); return a; };
const mac = (t) => { const a = app('darwin'); t.after(a.end); return a; };

// ---- full screen

test('Windows: full screen is entered, and the same toggle leaves it', (t) => {
  const a = windows(t);
  assert.equal(a.label(/Full Screen/), 'Enter Full Screen');
  a.ipc['window:toggleFullScreen']();
  assert.deepEqual(a.win.getBounds(), DISPLAY.bounds);
  assert.equal(a.win.isFullScreen(), false, 'as Electron answers there');
  assert.equal(a.label(/Full Screen/), 'Exit Full Screen', 'the menu knows');
  a.ipc['window:toggleFullScreen']();
  assert.deepEqual(a.win.calls.filter((c) => c[0] === 'setFullScreen'), [['setFullScreen', true], ['setFullScreen', false]], 'it asked to leave, not to enter again');
  assert.deepEqual(a.win.getBounds(), NORMAL, 'and the window has its size back');
  assert.equal(a.label(/Full Screen/), 'Enter Full Screen');
  assert.deepEqual(a.sent.map((s) => s[0]), ['enter-full-screen', 'leave-full-screen'], 'the page is told once each way');
  a.ipc['window:toggleFullScreen'](); a.ipc['window:toggleFullScreen'](); a.ipc['window:toggleFullScreen']();
  assert.deepEqual(a.win.getBounds(), DISPLAY.bounds, 'and so on');
});

test('Windows: the Mini Player is refused in full screen, and available again after it', (t) => {
  const a = windows(t);
  a.ipc['window:toggleFullScreen']();
  a.win.calls.length = 0;
  a.ipc['window:toggleMini']();
  assert.deepEqual([a.win.calls, a.state().mini], [[], false], 'it would have taken the display-sized frame for the normal window');
  a.ipc['window:toggleFullScreen']();
  a.ipc['window:toggleMini']();
  assert.equal(a.state().mini, true);
  a.ipc['window:toggleMini']();
  assert.deepEqual(a.win.getBounds(), NORMAL);
});

test('Windows: the display-sized frame of full screen is never saved as the window\'s size', (t) => {
  const a = windows(t);
  a.win.setBounds({ x: 300, y: 150, width: 1100, height: 650 }); a.settle();
  const before = a.saved();
  assert.deepEqual(before, { x: 300, y: 150, width: 1100, height: 650 });
  a.ipc['window:toggleFullScreen'](); a.settle();
  assert.deepEqual(a.saved(), before, 'the next launch would have opened covering the display');
  a.win.close();
  assert.deepEqual(a.saved(), before, 'nor when the app is closed in full screen');
});

test('Windows: after full screen the window is remembered again', (t) => {
  const a = windows(t);
  a.ipc['window:toggleFullScreen'](); a.ipc['window:toggleFullScreen']();
  a.win.setBounds({ x: 40, y: 50, width: 900, height: 620 }); a.settle();
  assert.deepEqual(a.saved(), { x: 40, y: 50, width: 900, height: 620 });
});

test('Windows: a drag does not move the window out of full screen', (t) => {
  const a = windows(t);
  a.ipc['window:toggleFullScreen']();
  a.ipc['window:beginDrag'](); a.ipc['window:dragTo'](null, { dx: 300, dy: 200 });
  assert.deepEqual(a.win.getBounds(), DISPLAY.bounds);
  a.ipc['window:toggleFullScreen']();
  a.ipc['window:beginDrag'](); a.ipc['window:dragTo'](null, { dx: 30, dy: 20 });
  assert.deepEqual(a.win.getBounds(), { ...NORMAL, x: NORMAL.x + 30, y: NORMAL.y + 20 }, 'out of it, it moves');
});

test('Windows: a window closed in full screen does not leave the next one thinking it is', (t) => {
  const a = windows(t);
  a.ipc['window:toggleFullScreen']();
  a.win.close();
  assert.equal(a.state().fullScreenKept, false);
  a.ctx.createMainWindow();
  a.ipc['window:toggleFullScreen']();
  assert.deepEqual(a.win.calls.filter((c) => c[0] === 'setFullScreen'), [['setFullScreen', true]], 'its first toggle enters');
});

test('the Mac: the window says when it is in full screen, and that alone is asked, as before', (t) => {
  const a = mac(t);
  a.ipc['window:toggleFullScreen']();
  assert.equal(a.win.isFullScreen(), true);
  assert.equal(a.state().fullScreenKept, false, 'nothing is kept for a window that answers for itself');
  assert.equal(a.label(/Full Screen/), 'Exit Full Screen');
  // The normal frame is still saved in full screen (getNormalBounds gives it there), as it always was.
  a.win.emit('resize'); a.settle();
  assert.deepEqual(a.saved(), NORMAL);
  // The Mini Player is refused; a drag is passed on (macOS itself does not move a full-screen window).
  a.ipc['window:toggleMini'](); assert.equal(a.state().mini, false);
  a.win.calls.length = 0;
  a.ipc['window:beginDrag'](); a.ipc['window:dragTo'](null, { dx: 5, dy: 6 });
  assert.deepEqual(a.win.calls, [['setPosition', 5, 6]]);
  a.ipc['window:toggleFullScreen']();
  assert.deepEqual(a.win.calls.filter((c) => c[0] === 'setFullScreen'), [['setFullScreen', false]]);
  assert.equal(a.label(/Full Screen/), 'Enter Full Screen');
});

// ---- maximize, for the button the page draws on Windows

test('Windows: the maximize button maximizes and puts back, and the page is told each time', (t) => {
  const a = windows(t);
  a.ipc['window:toggleMaximize']();
  assert.deepEqual(a.win.getBounds(), DISPLAY.workArea);
  assert.deepEqual(a.says('window-maximized'), [{ on: true }]);
  assert.equal(a.label(/^(Maximize|Restore)$/), 'Restore', 'the Window menu names what the press will do');
  a.ipc['window:toggleMaximize']();
  assert.deepEqual(a.win.getBounds(), NORMAL);
  assert.deepEqual(a.says('window-maximized'), [{ on: true }, { on: false }]);
  assert.equal(a.label(/^(Maximize|Restore)$/), 'Maximize');
  assert.equal(a.state().maximizedFrom, null);
});

test('Windows: maximize, full screen, back, restore: the window gets its own size back', (t) => {
  const a = windows(t);
  a.ipc['window:toggleMaximize']();
  a.ipc['window:toggleFullScreen'](); a.ipc['window:toggleFullScreen']();
  assert.deepEqual(a.win.getBounds(), DISPLAY.workArea, 'back from full screen it is maximized, as it was');
  assert.deepEqual(a.win.restoreFrame, DISPLAY.workArea, 'and Electron\'s one frame to go back to is now the maximized one');
  a.ipc['window:toggleMaximize']();
  assert.deepEqual(a.win.getBounds(), NORMAL, 'unmaximize() alone left it filling the screen, for good');
  assert.deepEqual(a.says('window-maximized'), [{ on: true }, { on: false }]);
});

test('Windows: maximize is ignored in full screen and in the Mini Player', (t) => {
  const a = windows(t);
  a.ipc['window:toggleFullScreen']();
  a.ipc['window:toggleMaximize']();
  assert.deepEqual([a.win.getBounds(), a.says('window-maximized')], [DISPLAY.bounds, []]);
  assert.equal(a.items().find((i) => i.label === 'Maximize').enabled, false, 'and its menu item says so');
  a.ipc['window:toggleFullScreen']();
  a.ipc['window:toggleMini']();
  const mini = a.win.getBounds();
  a.ipc['window:toggleMaximize']();
  assert.deepEqual([a.win.getBounds(), a.says('window-maximized')], [mini, []]);
});

test('Windows: a maximized window is remembered as the frame it goes back to', (t) => {
  const a = windows(t);
  a.ipc['window:toggleMaximize'](); a.settle();
  assert.deepEqual(a.saved(), NORMAL);
  // Also once full screen has overwritten the frame Electron would have answered with.
  a.ipc['window:toggleFullScreen'](); a.ipc['window:toggleFullScreen'](); a.settle();
  assert.deepEqual(a.win.getNormalBounds(), DISPLAY.workArea);
  assert.deepEqual(a.saved(), NORMAL, 'the next launch would have opened the size of the screen');
  a.win.close();
  assert.deepEqual(a.saved(), NORMAL);
  assert.equal(a.state().maximizedFrom, null, 'and nothing is carried to the next window');
});

test('Windows: a maximized window is not dragged out of place, and moves again once it is put back', (t) => {
  const a = windows(t);
  a.ipc['window:toggleMaximize']();
  a.ipc['window:beginDrag'](); a.ipc['window:dragTo'](null, { dx: 80, dy: 40 });
  assert.deepEqual(a.win.getBounds(), DISPLAY.workArea);
  a.ipc['window:toggleMaximize']();
  a.ipc['window:beginDrag'](); a.ipc['window:dragTo'](null, { dx: 80, dy: 40 });
  assert.deepEqual(a.win.getBounds(), { ...NORMAL, x: NORMAL.x + 80, y: NORMAL.y + 40 });
});

test('Windows: from the Mini Player back to a maximized window, and then back to its own size', (t) => {
  const a = windows(t);
  a.ipc['window:toggleMaximize']();
  a.ipc['window:toggleMini'](); a.ipc['window:toggleMini']();
  assert.deepEqual(a.win.getBounds(), DISPLAY.workArea);
  a.ipc['window:toggleMaximize']();
  assert.deepEqual(a.win.getBounds(), NORMAL);
});

// A window that fills the work area without ever having been maximized (stretched there by hand) counts as
// maximized to Electron, which has no frame to go back to for it: its unmaximize() would set an empty one.
test('Windows: a window that merely fills the work area is not shrunk to nothing by the button', (t) => {
  const a = windows(t);
  a.win.setBounds(DISPLAY.workArea);
  assert.equal(a.win.isMaximized(), true);
  a.ipc['window:toggleMaximize']();
  assert.deepEqual([a.win.getBounds(), a.says('window-maximized')], [DISPLAY.workArea, []]);
});

test('Windows: a drag sets the size it began with at every step', (t) => {
  const a = windows(t);
  a.ipc['window:beginDrag'](); a.win.calls.length = 0;
  a.ipc['window:dragTo'](null, { dx: 10.4, dy: 20.6 }); a.ipc['window:dragTo'](null, { dx: 11, dy: 21 });
  assert.deepEqual(a.win.calls, [['setBounds', { x: 210, y: 141, width: 1000, height: 600 }], ['setBounds', { x: 211, y: 141, width: 1000, height: 600 }]],
    'setPosition re-applies the size it reads back, which creeps at 125% and 150% scaling');
});

test('the Mac: a zoomed window is as before, and the page hears of it', (t) => {
  const a = mac(t);
  const menus = a.ctx.Menu.getApplicationMenu().template;
  assert.ok(menus.some((m) => m.role === 'windowMenu'), 'the system\'s own Window menu');
  a.win.maximize();                       // Window > Zoom
  assert.deepEqual(a.says('window-maximized'), [{ on: true }]);
  assert.equal(a.ctx.Menu.getApplicationMenu().template, menus, 'the menu is not rebuilt for it');
  assert.equal(a.state().maximizedFrom, null);
  a.win.calls.length = 0;
  a.ipc['window:beginDrag'](); a.ipc['window:dragTo'](null, { dx: 7, dy: 8 });
  assert.deepEqual(a.win.calls, [['setPosition', 7, 8]], 'it is dragged as any window, by position alone');
  a.settle();
  assert.deepEqual(a.saved(), NORMAL, 'and remembered by its normal frame');
});

test('the Mac: were its page to have the button, it would zoom and unzoom as the Window menu does', (t) => {
  const a = mac(t);
  a.ipc['window:toggleMaximize']();
  assert.deepEqual([a.win.getBounds(), a.says('window-maximized')], [DISPLAY.workArea, [{ on: true }]]);
  a.ipc['window:toggleMaximize']();
  assert.deepEqual([a.win.getBounds(), a.says('window-maximized')], [NORMAL, [{ on: true }, { on: false }]]);
  a.win.maximize();                       // zoomed from the Window menu: the button puts that back too
  a.ipc['window:toggleMaximize']();
  assert.deepEqual(a.win.getBounds(), NORMAL);
});

// ---- the menu, popped up from the page's menu button

test('window:showMenu pops the application menu up at that point of the window', (t) => {
  const a = windows(t);
  a.ipc['window:showMenu'](null, { x: 12.4, y: 30.6 });
  assert.deepEqual(a.popups, [{ window: a.win, x: 12, y: 31 }]);
});

test('window:showMenu with no usable place opens the menu at the pointer; with no window, nothing', (t) => {
  const a = windows(t);
  for (const where of [undefined, {}, { x: 5 }, { x: '5', y: '6' }, { x: NaN, y: 3 }, { x: Infinity, y: 3 }, { x: null, y: null }]) a.ipc['window:showMenu'](null, where);
  assert.equal(a.popups.length, 7);
  for (const p of a.popups) assert.deepEqual(Object.keys(p), ['window'], 'no x or y: Electron uses the pointer');
  a.win.close(); a.popups.length = 0;
  a.ipc['window:showMenu'](null, { x: 1, y: 2 });
  assert.deepEqual(a.popups, []);
});
