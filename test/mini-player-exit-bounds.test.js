'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Leaving the mini player puts the window back where it was. Two ways that went wrong:
//  - The pre-mini bounds were restored blindly. Enter the mini player on an external monitor, unplug it (or wake
//    from sleep without it), leave the mini player: setBounds put the window back on a display that no longer
//    exists. The launch path already clamps saved bounds to the current displays (window-state.js restore()).
//  - Cmd+Shift+M in fullscreen captured the screen-sized fullscreen frame as the "normal" bounds, set mini=true
//    (which stops rememberWindow saving geometry) and floated the window; the next toggle then gave a
//    screen-sized normal window.
// These run the real window:toggleMini code from main.js against a fake BrowserWindow.
const MAIN = path.join(__dirname, '../src/main/main.js');
const src = fs.readFileSync(MAIN, 'utf8');

function slice(startMarker, endMarker) {
  const start = src.indexOf(startMarker);
  assert.ok(start >= 0, 'could not find ' + startMarker);
  const end = src.indexOf(endMarker, start);
  assert.ok(end > start, 'could not find the end of ' + startMarker);
  return src.slice(start, end);
}

const BUILTIN = { workArea: { x: 0, y: 25, width: 1440, height: 875 } };
const EXTERNAL = { workArea: { x: 1440, y: 0, width: 2560, height: 1440 } };

function harness({ bounds, displays, fullScreen = false }) {
  const ipc = {};
  const calls = [];
  const win = {
    bounds: { ...bounds },
    fullScreen,
    isFullScreen() { return this.fullScreen; },
    getBounds() { return { ...this.bounds }; },
    getNormalBounds() { return { ...this.bounds }; },
    setSize(w, h) { calls.push(['setSize', w, h]); this.bounds.width = w; this.bounds.height = h; },
    setBounds(b) { calls.push(['setBounds', { ...b }]); this.bounds = { ...this.bounds, ...b }; },
    center() { calls.push(['center']); },
    setAlwaysOnTop(v) { calls.push(['setAlwaysOnTop', v]); }
  };
  const screen = { displays, getAllDisplays() { return this.displays; } };
  const ctx = {
    require: require('module').createRequire(MAIN), mainWindow: win, screen,
    ipcMain: { on: (ch, fn) => { ipc[ch] = fn; } }
  };
  vm.createContext(ctx);
  vm.runInContext(slice('  // Float-on-top + mini-player', "  ipcMain.on('window:close'"), ctx);
  return { ipc, win, screen, calls };
}

test('leaving the mini player after its display was unplugged does not put the window off-screen', () => {
  const h = harness({ bounds: { x: 2000, y: 200, width: 1200, height: 700 }, displays: [BUILTIN, EXTERNAL] });
  h.ipc['window:toggleMini']();
  h.screen.displays = [BUILTIN];            // the external monitor goes away while mini
  h.calls.length = 0;
  h.ipc['window:toggleMini']();
  const placed = h.calls.find((c) => c[0] === 'setBounds');
  assert.ok(!placed || (placed[1].x == null && placed[1].y == null) || placed[1].x + placed[1].width <= 1440,
    'restored onto the missing display: ' + JSON.stringify(placed));
  assert.ok(h.calls.some((c) => c[0] === 'center'), 'expected the window to be re-centred on a display that exists');
  assert.strictEqual(h.win.bounds.width, 1200);
  assert.strictEqual(h.win.bounds.height, 700);
});

test('leaving the mini player on the same display restores the exact pre-mini bounds', () => {
  const pre = { x: 100, y: 120, width: 1200, height: 700 };
  const h = harness({ bounds: pre, displays: [BUILTIN] });
  h.ipc['window:toggleMini']();
  h.ipc['window:toggleMini']();
  assert.deepStrictEqual(h.win.bounds, pre);
  assert.ok(!h.calls.some((c) => c[0] === 'center'));
});

test('the mini player toggle does nothing in fullscreen', () => {
  const h = harness({ bounds: { x: 0, y: 0, width: 1440, height: 900 }, displays: [BUILTIN], fullScreen: true });
  h.ipc['window:toggleMini']();
  assert.deepStrictEqual(h.calls, [], 'fullscreen window was resized/floated: ' + JSON.stringify(h.calls));
  // Out of fullscreen, the next toggle must ENTER the mini player (mini was not left stuck on).
  h.win.fullScreen = false;
  h.win.bounds = { x: 100, y: 120, width: 1200, height: 700 };
  h.ipc['window:toggleMini']();
  assert.ok(h.calls.some((c) => c[0] === 'setSize' && c[1] === 480 && c[2] === 270), 'expected to enter the mini player');
});
