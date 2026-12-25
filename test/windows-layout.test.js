'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

// Unit tests cannot see layout. test/helpers/windows-layout.js draws the real page in Electron as Windows shows it
// (the page is told it runs there, whatever the host is) and measures it at six window sizes: the window's own
// buttons at the top right, a message beside them and never under them, the menus and the three dialogs below them,
// and Tab through each dialog with the control that has the focus in full view. It then draws the page for the Mac
// and checks that its three buttons, its message and its font are where and what they were.
// test/renderer-layout.test.js (build/check-layout.js) does the rest for the Mac's layout.
// Needs the Electron binary; CI's fast job installs with --ignore-scripts and skips it.
let electronBin = null;
try { const p = require('electron'); if (typeof p === 'string' && fs.existsSync(p)) electronBin = p; } catch (e) { /* not installed */ }
// Linux draws only onto a display, and as root Chromium will not start with its sandbox on. A Mac and Windows need neither.
const noDisplay = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY;
const asRoot = process.platform === 'linux' && typeof process.getuid === 'function' && process.getuid() === 0;

test('on Windows the window buttons, messages, menus and dialogs fit and keep clear of each other; the Mac\'s are where they were',
  // Windows only: it starts Electron, and on the Mac's slow CI runner that load pushed an unrelated, already slow
  // test file past its 60 s limit. CI's Windows packaging job has Electron and runs this file by name.
  { skip: process.platform !== 'win32' ? 'measured on Windows, with its fonts' : !electronBin ? 'Electron binary not installed' : noDisplay ? 'no display to draw on' : false, timeout: 90000 }, () => {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const r = spawnSync(electronBin, [...(asRoot ? ['--no-sandbox'] : []), path.join(__dirname, 'helpers', 'windows-layout.js')], { env, encoding: 'utf8', timeout: 80000 });
    const json = (r.stdout || '').slice((r.stdout || '').indexOf('{'));
    let parsed; try { parsed = JSON.parse(json); } catch (e) { assert.fail('the layout check produced no result: ' + (r.stderr || r.stdout || String(r.error)).slice(0, 400)); }
    assert.deepStrictEqual(parsed.problems, []);
  });
