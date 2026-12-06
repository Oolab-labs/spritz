'use strict';
// The Playback and View menus follow macOS conventions: Space is the play/pause key (Command-P is
// Print), full screen reads Enter/Exit Full Screen, a bare letter never becomes a registered menu
// shortcut (it would swallow that letter while typing a URL), and Developer Tools are for debug builds.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { playbackAndViewMenus } = require('../src/main/app-menu');

const items = (menus) => menus.flatMap((m) => m.submenu.flatMap((i) => (i.submenu ? [i, ...i.submenu] : [i])));
const build = (o = {}) => items(playbackAndViewMenus({ isMac: true, act: (a) => a, fullScreen: false, showDevTools: false, ...o }));

test('Play/Pause shows Space and does not take Command-P', () => {
  const all = build();
  const play = all.find((i) => /^Play/.test(i.label || ''));
  assert.equal(play.accelerator, 'Space');
  assert.equal(play.registerAccelerator, false); // the page handles Space, so text fields still get it
  assert.ok(!all.some((i) => /^(CmdOrCtrl|Cmd|Command)\+P$/i.test(i.accelerator || '')));
});

test('full screen is labelled by state', () => {
  assert.ok(build({ fullScreen: false }).some((i) => i.label === 'Enter Full Screen'));
  assert.ok(build({ fullScreen: true }).some((i) => i.label === 'Exit Full Screen'));
});

test('no bare-letter shortcut is registered with the menu', () => {
  const bare = build().filter((i) => /^[A-Za-z0-9]$/.test(i.accelerator || '') && i.registerAccelerator !== false);
  assert.deepEqual(bare.map((i) => i.label), []);
});

test('Developer Tools only in debug builds', () => {
  assert.ok(!build().some((i) => i.role === 'toggleDevTools'));
  assert.ok(build({ showDevTools: true }).some((i) => i.role === 'toggleDevTools'));
});

// A mouse click leaves focus on the control-bar button, and the global Space shortcut deliberately
// leaves Space to a focused button, so Space then pressed Stop or reopened a menu instead of pausing.
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
test('a mouse click on a control-bar button does not keep keyboard focus', () => {
  const listeners = []; let blurred = 0;
  const btn = { blur: () => { blurred++; }, closest: (sel) => (/\.controls/.test(sel) ? btn : null) };
  const ctx = { document: { addEventListener: (type, fn, opts) => listeners.push({ type, fn }) } };
  vm.createContext(ctx);
  const start = source.indexOf('// ---- control-bar focus after mouse clicks');
  assert.ok(start >= 0, 'control-bar focus handler missing');
  vm.runInContext(source.slice(start, source.indexOf('\n}', source.indexOf('addEventListener', start)) + 3), ctx);
  const click = listeners.find((l) => l.type === 'click');
  click.fn({ detail: 1, target: btn }); assert.equal(blurred, 1);   // mouse
  click.fn({ detail: 0, target: btn }); assert.equal(blurred, 1);   // keyboard (Enter/Space): keep focus ring
});

test('Command-F is not full screen (it is Find on the Mac)', () => {
  const line = source.split('\n').find((l) => /case 70:/.test(l));
  assert.ok(line && !/e\.metaKey \|\|/.test(line) && /!e\.metaKey/.test(line), line); // old: `if (e.metaKey || !typing)`
});
