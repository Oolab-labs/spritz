'use strict';
// The main window is transparent and titled. With the default title bar, macOS keeps an invisible
// 32-point strip at the top of the window: the window's rounded top corners sit inside that strip,
// where nothing is drawn, and the page and the video below it start with a straight, square edge.
// The bottom corners were round (macOS masks them), the top ones were not. Running the content
// view up to the window's real top (`titleBarStyle: 'hidden'`, a full-size content view) puts the
// picture under the same rounded mask. macOS then shows its own traffic lights there, next to the
// app's drawn ones (#winctl), so they are hidden again.
// Measured on hardware with a window capture: before, the strip above the picture was transparent
// and the picture's top corners were square; this test pins the window options that fix it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = process.env.SPRITZ_TEST_APP_ROOT || path.join(__dirname, '..');
const mainSource = fs.readFileSync(path.join(ROOT, 'src/main/main.js'), 'utf8');

function createMainWindowBody() {
  const head = 'function createMainWindow() {';
  const start = mainSource.indexOf(head);
  assert.ok(start >= 0, 'main.js: createMainWindow not found');
  let depth = 0;
  for (let i = start + head.length - 1; i < mainSource.length; i++) {
    if (mainSource[i] === '{') depth++;
    else if (mainSource[i] === '}' && --depth === 0) return mainSource.slice(start, i + 1);
  }
  throw new Error('unbalanced createMainWindow');
}

function windowOptions() {
  const body = createMainWindowBody();
  const at = body.indexOf('new BrowserWindow(');
  assert.ok(at >= 0, 'createMainWindow: new BrowserWindow( not found');
  let depth = 0, from = body.indexOf('{', at);
  for (let i = from; i < body.length; i++) {
    if (body[i] === '{') depth++;
    else if (body[i] === '}' && --depth === 0) {
      const sandbox = { restored: {}, windowState: { MIN_W: 1, MIN_H: 1 }, path, __dirname: '/x' };
      vm.createContext(sandbox);
      return vm.runInContext('(' + body.slice(from, i + 1) + ')', sandbox);
    }
  }
  throw new Error('unbalanced BrowserWindow options');
}

test('the main window runs its content up to the rounded top edge', () => {
  const o = windowOptions();
  assert.equal(o.transparent, true, 'the window stays transparent (the video shows through the page)');
  assert.equal(o.frame, true, 'stays titled: frameless + transparent + resizable hits Electron #49173');
  assert.equal(o.titleBarStyle, 'hidden', 'content must reach the window top, inside its rounded mask');
});

test("macOS's own traffic lights stay hidden: the app draws its own", () => {
  const body = createMainWindowBody();
  assert.match(body, /mainWindow\.setWindowButtonVisibility\(false\)/,
    'with a hidden title bar macOS shows its buttons over the page, next to #winctl');
});
