'use strict';
// The application menu on Windows. It has no bar to sit in there (the window has no frame, and Electron draws
// a menu bar only in a frame): its accelerators work, and the page's menu button pops it up. What was shaped
// for the Mac in it gets its Windows form, and the Mac's menu stays as it was, item for item.
// main.js's own buildMenu runs here, with a stand-in for Electron's Menu that keeps the template.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { playbackAndViewMenus, windowMenu } = require('../src/main/app-menu');
const MAIN = path.join(__dirname, '../src/main/main.js');
const src = fs.readFileSync(MAIN, 'utf8');

const plain = (v) => JSON.parse(JSON.stringify(v)); // labels, roles and accelerators: what a person sees
// The same without `enabled`: whether the TV installer and the licences are there depends on the checkout.
const worded = (v) => JSON.parse(JSON.stringify(v, (k, x) => k === 'enabled' ? undefined : x));

function menuOf(platform, { fullScreen = false, maximized = false } = {}) {
  let template = null; const asked = [], sent = [], opened = [];
  const win = { isDestroyed: () => false, isFullScreen: () => fullScreen, isMaximized: () => { asked.push('isMaximized'); return maximized; } };
  const ctx = {
    require: require('module').createRequire(MAIN), __dirname: path.dirname(MAIN), path, fs,
    process: { platform, env: {}, resourcesPath: platform === 'win32' ? 'C:\\Program Files\\Spritz\\resources' : '/Applications/Spritz.app/Contents/Resources' },
    app: { isPackaged: true, getVersion: () => '2.0.0', getPath: (name) => platform === 'win32' ? 'C:\\Users\\k\\' + name : '/Users/k/' + name },
    Menu: { buildFromTemplate: (t) => t, setApplicationMenu: (t) => { template = t; } },
    shell: { openPath: (p) => opened.push(['openPath', p]), showItemInFolder: (p) => opened.push(['showItemInFolder', p]), openExternal() {} },
    checkForUpdates() {}, send: (channel, action) => sent.push([channel, action]),
    mainWindow: win, inFullScreen: () => fullScreen, toggleMaximize: () => sent.push(['toggleMaximize'])
  };
  const a = src.indexOf('  function buildMenu() {'), b = src.indexOf('  // Attach the native video surface', a);
  assert.ok(a >= 0 && b > a);
  vm.runInNewContext(src.slice(a, b) + '\nbuildMenu();', ctx);
  const items = (label) => template.find((m) => (m.label || m.role) === label).submenu;
  // Array.from: the template was made in main.js's sandbox, and a list mapped from it there does not compare with one written here.
  return { template, items, sent, asked, opened, tops: Array.from(template, (m) => m.label || m.role) };
}

test('Windows: File comes first and ends in Quit; there is no Mac application menu', () => {
  const m = menuOf('win32');
  assert.deepEqual(m.tops, ['File', 'editMenu', 'Playback', 'View', 'Window', 'help']);
  assert.deepEqual(plain(m.items('File')), [
    { label: 'Open File…', accelerator: 'CmdOrCtrl+O' }, { label: 'Open URL…', accelerator: 'CmdOrCtrl+U' }, { type: 'separator' }, { role: 'quit' }
  ]);
});

test('Windows: full screen is F11, and no accelerator anywhere names the Mac\'s Command key alone', () => {
  const m = menuOf('win32');
  const all = m.template.flatMap((top) => (top.submenu || []).flatMap((i) => (i.submenu ? [i, ...i.submenu] : [i])));
  assert.equal(all.find((i) => i.label === 'Enter Full Screen').accelerator, 'F11');
  const keys = all.map((i) => i.accelerator).filter(Boolean);
  assert.ok(keys.length >= 10);
  for (const k of keys) assert.ok(!/(^|\+)(Cmd|Command|Super|Meta|Option)(\+|$)/i.test(k), k + ' cannot be typed on Windows');
  assert.ok(keys.includes('CmdOrCtrl+,'), 'Settings');
  assert.ok(keys.includes('CmdOrCtrl+Shift+T') && keys.includes('CmdOrCtrl+Shift+M'), 'Float on Top and Mini Player');
});

test('Windows: the Window menu says Maximize and Restore, not Zoom, and both use the page button\'s toggle', () => {
  const m = menuOf('win32');
  assert.deepEqual(plain(m.items('Window')), [{ role: 'minimize' }, { label: 'Maximize', enabled: true }, { role: 'close' }]);
  m.items('Window')[1].click();
  assert.deepEqual(m.sent, [['toggleMaximize']]);
  assert.equal(menuOf('win32', { maximized: true }).items('Window')[1].label, 'Restore');
  assert.equal(menuOf('win32', { fullScreen: true }).items('Window')[1].enabled, false, 'the toggle is ignored in full screen');
  assert.ok(!JSON.stringify(m.template).includes('Zoom') && !m.template.some((t) => t.role === 'windowMenu'));
});

test('Windows: Help speaks of File Explorer, and offers no crash-reports folder that is not there', () => {
  const m = menuOf('win32');
  const labels = m.items('help').map((i) => i.label).filter(Boolean);
  assert.deepEqual(labels, ['Spritz Help', 'Report an Issue…', 'Check for Updates…', 'Show Logs in File Explorer',
    'Show Receiver Installer in File Explorer', 'Show Licenses in File Explorer', 'Spritz 2.0.0']);
  assert.ok(!/Finder|Mac/.test(JSON.stringify(m.template)), 'nothing in the menu names the Mac or its Finder');
  // Show Logs opens the app's own data folder, which is there on Windows as on the Mac (no mpv.log in it yet).
  m.items('help').find((i) => /^Show Logs/.test(i.label)).click();
  assert.deepEqual(m.opened, [['openPath', 'C:\\Users\\k\\userData']]);
});

test('Windows: a menu item still reaches the page as its action', () => {
  const m = menuOf('win32');
  m.items('View').find((i) => i.label === 'Settings…').click();
  m.items('View').find((i) => i.label === 'Mini Player').click();
  assert.deepEqual(m.sent, [['menu-action', 'settings'], ['menu-action', 'mini']]);
});

// What the Mac's menu was before Windows, written out: it must not move.
test('the Mac: the menu is what it was, item for item', () => {
  const m = menuOf('darwin');
  assert.deepEqual(m.tops, ['appMenu', 'File', 'editMenu', 'Playback', 'View', 'windowMenu', 'help']);
  assert.deepEqual(plain(m.template[0]), { role: 'appMenu' });
  assert.deepEqual(plain(m.items('File')), [
    { label: 'Open File…', accelerator: 'CmdOrCtrl+O' }, { label: 'Open URL…', accelerator: 'CmdOrCtrl+U' }, { type: 'separator' }, { role: 'close' }
  ]);
  assert.deepEqual(plain(m.template[2]), { role: 'editMenu' });
  assert.deepEqual(plain(m.items('Playback')), [
    { label: 'Play/Pause', accelerator: 'Space', registerAccelerator: false }, { label: 'Stop', accelerator: 'CmdOrCtrl+.' }
  ]);
  assert.deepEqual(plain(m.items('View')), [
    { label: 'Enter Full Screen', accelerator: 'Ctrl+Cmd+F' }, { label: 'Show/Hide Stats', accelerator: 'I', registerAccelerator: false }, { type: 'separator' },
    { label: 'Settings…', accelerator: 'CmdOrCtrl+,' }, { type: 'separator' },
    { label: 'Float on Top', accelerator: 'CmdOrCtrl+Shift+T' }, { label: 'Mini Player', accelerator: 'CmdOrCtrl+Shift+M' }, { type: 'separator' },
    { label: 'Anime4K Upscale', submenu: [
      { label: 'Off', accelerator: 'Ctrl+0' }, { label: 'Mode A (1080p source)', accelerator: 'Ctrl+1' },
      { label: 'Mode B (720p source)', accelerator: 'Ctrl+2' }, { label: 'Mode C (480p source)', accelerator: 'Ctrl+3' }] }
  ]);
  assert.deepEqual(plain(m.template[5]), { role: 'windowMenu' });
  assert.deepEqual(worded(m.items('help')), [
    { label: 'Spritz Help' }, { label: 'Report an Issue…' }, { label: 'Check for Updates…' }, { type: 'separator' },
    { label: 'Show Logs in Finder' }, { label: 'Show Crash Reports in Finder' },
    { label: 'Show Receiver Installer in Finder' }, { label: 'Show Licenses in Finder' },
    { type: 'separator' }, { label: 'Spritz 2.0.0' }
  ]);
  assert.deepEqual(m.asked, [], 'and the window is not asked whether it is maximized: nothing in this menu depends on it');
  assert.equal(menuOf('darwin', { fullScreen: true }).items('View')[0].label, 'Exit Full Screen');
});

test('the Mac: the crash reports it shows are the system\'s, in the home folder\'s Library', () => {
  const m = menuOf('darwin');
  m.items('help').find((i) => /^Show Crash Reports/.test(i.label)).click();
  assert.deepEqual(m.opened, [['openPath', path.join('/Users/k/home', 'Library', 'Logs', 'DiagnosticReports')]]);
});

// ---- the two templates on their own

test('windowMenu: anything that is not Windows keeps the system\'s own Window menu', () => {
  for (const platform of ['darwin', 'linux', undefined]) assert.deepEqual(windowMenu({ platform, maximized: true, fullScreen: true, toggleMaximize() {} }), { role: 'windowMenu' });
});

test('playbackAndViewMenus: off the Mac full screen is F11 and reads by state', () => {
  const view = playbackAndViewMenus({ isMac: false, act: (a) => a, fullScreen: true, showDevTools: false })[1].submenu;
  assert.deepEqual([view[0].label, view[0].accelerator], ['Exit Full Screen', 'F11']);
});
