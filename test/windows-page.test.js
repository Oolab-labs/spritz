'use strict';
// The window on Windows: the whole page as shipped (helpers/mac-window.js), told by the preload that it runs there.
// Windows has no AirPlay, no title bar and no menu bar for this window, calls the computer a PC, and puts its commands
// on Ctrl and Alt. Each test also opens the same page as the Mac has it, which must be as it was.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { macWindow } = require('./helpers/mac-window');

const open = async (platform, answers) => {
  const m = macWindow({ vpnStatus: { active: false }, 'history.recents': () => [], 'receiver.list': () => [], 'receiver.pending': () => [], ...answers }, platform);
  await m.settle(); return m;
};
const windows = (answers) => open('win32', answers);
const macs = async (answers) => [await open('darwin', answers), await open(undefined, answers)]; // told it is a Mac, and told nothing
const up = (el) => !el.classList.contains('hidden');
// A film playing in the window, which a TV could take.
async function playing(m, file) {
  m.run('routeSource(' + JSON.stringify(file || '/films/A Film.mkv') + ')'); await m.settle();
  await m.emit('player.onEvent', { type: 'file-loaded' });
  await m.emit('airplay.onEvent', { type: 'castable', castable: true }); // main says a TV can have it (the flag comes over this channel on both)
  m.forget();
}
const buttons = (m) => m.el('winctl').children.filter((c) => c.tagName).map((b) => b.id);

test('the page knows it is on Windows only when the preload says so', async () => {
  assert.equal((await windows()).w.document.body.classList.contains('win'), true);
  for (const m of await macs()) assert.equal(m.w.document.body.className, '', 'nothing of Windows on the Mac page');
});

// ---- AirPlay ----
test('Windows has no AirPlay: the row is out of the menu and of the Tab order, and no native picker is ever placed or asked for', async () => {
  const m = await windows(); await playing(m);
  assert.equal(up(m.el('cast')), true, 'the Cast button is there for the routes Windows has');
  await m.click(m.el('cast')); await m.tick(200); // the Mac places its picker on the frames after the menu opens
  assert.equal(up(m.el('menu-cast')), true);
  assert.equal(up(m.el('cast-airplay-row')), false, 'the row is hidden, not removed: the Mac needs it');
  assert.deepEqual(m.log.filter((c) => /^airplay\./.test(c[0])), [], 'nothing is asked of AirPlay');
  await m.key(27, 'Escape'); await m.tick(200);
  assert.equal(up(m.el('menu-cast')), false);
  assert.deepEqual(m.log.filter((c) => /^airplay\./.test(c[0])), [], 'nor when the menu closes');

  for (const mac of await macs()) {
    await playing(mac); await mac.click(mac.el('cast')); await mac.tick(200);
    assert.equal(up(mac.el('cast-airplay-row')), true, 'the Mac keeps its row');
    assert.ok(mac.log.some((c) => /^airplay\.(show|hide)Button$/.test(c[0])), 'and places its picker over it');
  }
});

test('with the row gone and no TV found, the menu says so and how to look again', async () => {
  const m = await windows(); await playing(m);
  await m.emit('cast.onEvent', { type: 'discovery', state: { phase: 'searching', found: 0 } });
  await m.click(m.el('cast'));
  const rows = () => m.el('menu-cast').querySelectorAll('li').filter((li) => up(li)).map((li) => li.textContent);
  assert.deepEqual(rows(), ['Searching for TVs…']);
  await m.emit('cast.onEvent', { type: 'discovery', state: { phase: 'done', found: 0 } });
  await m.emit('dlna.onEvent', { type: 'discovery', state: { phase: 'done', found: 0 } });
  assert.deepEqual(rows(), ['No video receivers found']);
  assert.equal(m.el('cast-help').open, true, 'why, per kind of TV, in full view');
  assert.match(m.el('cast-discovery').textContent, /Google Cast: no TVs replied\..*\nDLNA: no TVs replied\./);
  assert.equal(up(m.el('cast-discovery-retry')), true);
  assert.equal(m.el('cast-discovery-retry').disabled, false, 'Retry is there to press');
  // A TV that is found takes the first place the AirPlay row had on the Mac.
  await m.emit('cast.onEvent', { type: 'devices', devices: [{ name: 'Den TV', host: '10.0.0.5' }] });
  assert.deepEqual(rows(), ['Den TVGoogle Cast · tracks on PC']);
});

test('the button, the menu and its rows say Cast, and call the computer a PC', async () => {
  const m = await windows(); await playing(m);
  assert.deepEqual([m.el('cast').title, m.el('cast').getAttribute('aria-label')], ['Cast', 'Cast']);
  assert.deepEqual([m.el('menu-cast').getAttribute('aria-label'), m.el('menu-cast').querySelector('.menu-title').textContent], ['Cast', 'Cast']);
  await m.emit('receiver.onEvent', { type: 'targets', targets: [{ id: 'tv', name: 'Den', status: 'online' }] });
  const row = m.el('receiver-list').querySelector('li');
  assert.match(row.textContent, /Spritz Receiver · tracks on PC or TV/);
  await m.emit('cast.onEvent', { type: 'discovery', state: { phase: 'searching', found: 0 } });
  assert.equal(m.el('cast').title, 'Cast (searching for TVs)');
  await m.emit('cast.onEvent', { type: 'discovery', state: { phase: 'done', errors: { EACCES: 2 } } });
  assert.match(m.el('home-discovery').textContent, /^Google Cast: network access refused\. Allow Spritz on private networks in Windows Firewall, then retry\./);

  for (const mac of await macs()) {
    await playing(mac);
    assert.deepEqual([mac.el('cast').title, mac.el('menu-cast').getAttribute('aria-label'), mac.el('menu-cast').querySelector('.menu-title').textContent],
      ['Cast or AirPlay', 'Cast and AirPlay', 'Cast / AirPlay']);
    await mac.emit('cast.onEvent', { type: 'discovery', state: { phase: 'done', errors: { EACCES: 2 } } });
    assert.match(mac.el('home-discovery').textContent, /^Google Cast: network access refused\. Check Spritz’s Local Network permission, then retry\./);
  }
});

// ---- words ----
const MAC_ONLY = /\bMac\b|macOS|Finder|AirPlay|Return ·|System Settings|Local Network|⌘/;
// Every text and name in the page, but for what Windows never shows: the AirPlay row, and the overlay's texts for a
// cast that has not begun (each cast writes its own before the overlay is shown).
function said(m) {
  const out = [];
  (function walk(el) {
    if (el.id === 'cast-airplay-row' || el.id === 'casting-overlay' || el.tagName === 'SCRIPT') return;
    for (const name of ['title', 'aria-label', 'placeholder']) if (el.getAttribute(name)) out.push(el.getAttribute(name));
    if (el.text) out.push(el.text);
    for (const c of el.children) if (c.tagName) walk(c); else if (c.textContent) out.push(c.textContent);
  })(m.w.document.body);
  return out;
}

test('nothing the Windows page says names the Mac, Finder, AirPlay or the Return key', async () => {
  const m = await windows({ 'receiver.macAddress': () => '192.168.1.9' }); await playing(m);
  await m.emit('receiver.onEvent', { type: 'targets', targets: [{ id: 'tv', name: 'Den', status: 'online' }] });
  await m.emit('cast.onEvent', { type: 'devices', devices: [{ name: 'Den TV', host: '10.0.0.5' }] });
  await m.emit('dlna.onEvent', { type: 'devices', devices: [{ name: 'Den TV', location: 'http://10.0.0.5:9197/d.xml' }] });
  await m.emit('menu.onAction', 'settings');
  const all = said(m);
  assert.ok(all.length > 150, 'the whole page was read (' + all.length + ' texts)');
  assert.deepEqual(all.filter((t) => MAC_ONLY.test(t)), []);
  assert.ok(all.includes('Show the TV installer in File Explorer') && all.includes('Enter · Esc'));
  assert.ok(all.includes('After 3 episodes in a row with no key pressed on this PC for 90 minutes, wait before playing the next one.'));
  assert.equal(m.el('devices-address').textContent, 'If your TV can’t find this PC, type this address on the TV: 192.168.1.9');
  // And the Mac page does say them: the same reading finds each one there.
  const [mac] = await macs({ 'receiver.macAddress': () => '192.168.1.9' });
  const theirs = said(mac).filter((t) => MAC_ONLY.test(t));
  for (const t of ['Show the TV installer in Finder', 'Return · Esc', 'Cast / AirPlay', 'If your TV can’t find this Mac, type this address on the TV: 192.168.1.9']) assert.ok(theirs.includes(t), t);
});

test('what the page says later: Return to PC, Back on this PC, and a message that named the Mac', async () => {
  const m = await windows(); await playing(m);
  const say = (m) => {
    m.run("setStopControl('receiver')"); const back = m.el('cast-stop-label').textContent;
    m.run("setStopControl('dlna')"); const stop = m.el('cast-stop-label').textContent;
    m.run('handBackNote = { source: sourceIntent, at: 61, byUser: true, loaded: true }; showHandBack()');
    m.run("toast('Could not stop receiver; retry Return to Mac', 3500, 'error')");
    return [back, stop, m.el('handback-text').textContent, m.el('toast').textContent];
  };
  assert.deepEqual(say(m), ['Return to PC', 'Stop Casting', 'Back on this PC. Paused here at 1:01.', 'Could not stop receiver; retry Return to PC']);
  m.run("toast('Paired', 2000, 'success')"); assert.equal(m.el('toast').textContent, 'Paired', 'any other message is as it was written');
  for (const mac of await macs()) {
    await playing(mac);
    assert.deepEqual(say(mac), ['Return to Mac', 'Stop Casting', 'Back on this Mac. Paused here at 1:01.', 'Could not stop receiver; retry Return to Mac']);
  }
});

// ---- the window's buttons ----
test('Windows has its own window buttons: the menu, minimize, maximize, close, in the order Tab takes them, each with a name', async () => {
  const m = await windows();
  assert.deepEqual(buttons(m), ['wc-menu', 'wc-min', 'wc-max', 'wc-close'], 'the full-screen button is the Mac\'s: it stays on the control bar and F11');
  for (const id of buttons(m)) {
    const b = m.el(id);
    assert.equal(b.tagName, 'BUTTON', id + ': Enter and Space press a button, and Tab stops at it');
    assert.ok(b.getAttribute('aria-label') && b.title, id + ' has a name');
    assert.equal(b.getAttribute('tabindex'), null, id + ' is not taken out of the Tab order');
  }
  assert.deepEqual(buttons(m).map((id) => m.el(id).getAttribute('aria-label')), ['Menu', 'Minimize', 'Maximize', 'Close']);
  assert.equal(m.el('wc-menu').getAttribute('aria-haspopup'), 'menu');
  // A click on one of them leaves the focus where it was (a field being typed in), as on the Mac's.
  const press = { type: 'mousedown', button: 0 }; m.el('wc-max').dispatchEvent(press);
  assert.equal(press.defaultPrevented, true);

  for (const mac of await macs()) {
    assert.deepEqual(buttons(mac), ['wc-close', 'wc-min', 'wc-full', 'wc-max', 'wc-menu'], 'the Mac\'s three, as they were; the two for Windows are in the markup, unseen (player.css)');
    assert.deepEqual(['wc-close', 'wc-min', 'wc-full'].map((id) => mac.el(id).getAttribute('aria-label')), ['Close', 'Minimize', 'Fullscreen']);
    await mac.click(mac.el('wc-full')); assert.deepEqual(mac.calls('fullscreen.toggle'), [[]]);
    assert.deepEqual(mac.calls('window.toggleMaximize').concat(mac.calls('window.showMenu')), []);
  }
});

test('minimize, maximize and close ask the window for it; the menu opens under its button', async () => {
  const m = await windows();
  await m.click(m.el('wc-min')); await m.click(m.el('wc-max')); await m.click(m.el('wc-close'));
  assert.deepEqual([m.calls('window.minimize'), m.calls('window.toggleMaximize'), m.calls('window.close')], [[[]], [[]], [[]]]);
  assert.deepEqual(m.calls('fullscreen.toggle'), [], 'maximize is not full screen');
  m.el('wc-menu').getBoundingClientRect = () => ({ left: 766.4, top: 0, right: 812.4, bottom: 32, width: 46, height: 32 });
  await m.click(m.el('wc-menu'));
  assert.deepEqual(m.calls('window.showMenu'), [[766, 32]], 'a point of the window in CSS pixels: the button\'s left edge, its lower edge');
  // The keyboard: Enter or Space on a button is a click with no pointer (detail 0), and the page's own keys stand down for it.
  m.forget(); m.el('wc-menu').focus();
  await m.key(13, 'Enter'); await m.key(32, ' ');
  assert.deepEqual(m.log, [], 'Enter and Space on the button are the button\'s alone: not Next episode, not Play');
  m.el('wc-menu').click(); m.el('wc-max').click();
  assert.deepEqual([m.calls('window.showMenu').length, m.calls('window.toggleMaximize').length], [1, 1]);
});

test('the middle button is named for what it will do: Maximize, Restore Down, and in full screen it leaves full screen', async () => {
  const m = await windows(), max = m.el('wc-max'), name = () => [max.title, max.getAttribute('aria-label'), m.w.document.body.classList.contains('maximized')];
  assert.deepEqual(name(), ['Maximize', 'Maximize', false]);
  await m.emit('window.onMaximized', true);
  assert.deepEqual(name(), ['Restore Down', 'Restore Down', true]);
  await m.emit('window.onMaximized', false);
  assert.deepEqual(name(), ['Maximize', 'Maximize', false]);
  await m.emit('fullscreen.onChange', true);
  assert.deepEqual(name(), ['Exit Full Screen', 'Exit Full Screen', false]);
  m.forget(); await m.click(max);
  assert.deepEqual([m.calls('fullscreen.toggle'), m.calls('window.toggleMaximize')], [[[]], []], 'there is nothing to maximize in full screen');
  await m.emit('fullscreen.onChange', false);
  assert.deepEqual(name(), ['Maximize', 'Maximize', false]);
});

test('a double click where the window is dragged from maximizes it on Windows, and is not also full screen', async () => {
  const m = await windows(); await playing(m);
  const twice = async (el) => { m.forget(); el.dispatchEvent({ type: 'dblclick' }); await m.settle(); return [m.calls('window.toggleMaximize').length, m.calls('fullscreen.toggle').length]; };
  assert.deepEqual(await twice(m.el('dragbar')), [1, 0], 'the strip over the picture');
  assert.deepEqual(await twice(m.el('player')), [0, 1], 'the picture itself is still full screen');
  m.run('stop()'); await m.settle();
  assert.deepEqual(await twice(m.el('home').querySelector('.drop-hint')), [1, 0], 'the home screen, which drags the window too');
  for (const id of ['open-file', 'devices-installer', 'home-code', 'wc-min']) assert.deepEqual(await twice(m.el(id)), [0, 0], id + ' is something to press, not the title bar');
  await m.emit('fullscreen.onChange', true);
  assert.deepEqual(await twice(m.el('home').querySelector('.drop-hint')), [0, 1], 'in full screen it leaves full screen');

  for (const mac of await macs()) {
    await playing(mac); mac.forget();
    mac.el('dragbar').dispatchEvent({ type: 'dblclick' });
    assert.deepEqual([mac.calls('fullscreen.toggle'), mac.calls('window.toggleMaximize')], [[[]], []], 'on the Mac the strip is part of the picture, as before');
    mac.run('stop()'); await mac.settle(); mac.forget();
    mac.el('home').querySelector('.drop-hint').dispatchEvent({ type: 'dblclick' });
    assert.deepEqual(mac.log.filter((c) => /^(window|fullscreen)\./.test(c[0])), [], 'and its home screen does nothing on a double click');
  }
});

// ---- keys ----
const stepsBack = (m) => m.calls('player.command').filter((c) => c[0] === 'frame-back-step').length;
test('Settings is Ctrl+comma on Windows, and does not also step the film back a frame', async () => {
  const m = await windows(); await playing(m);
  await m.key(188, ',', { ctrlKey: true });
  assert.deepEqual([up(m.el('settings-modal')), stepsBack(m)], [true, 0]);
  m.run('closeSettings()'); await m.key(188, ',');
  assert.deepEqual([up(m.el('settings-modal')), stepsBack(m)], [false, 1], 'a comma alone is still one frame back');
  await m.key(188, ',', { ctrlKey: true, altKey: true });
  assert.deepEqual([up(m.el('settings-modal')), stepsBack(m)], [false, 1], 'AltGr and comma types a letter on some keyboards: neither');
  await m.key(188, ',', { metaKey: true });
  assert.deepEqual([up(m.el('settings-modal')), stepsBack(m)], [false, 1], 'the Windows key and comma shows the desktop: neither');

  for (const mac of await macs()) {
    await playing(mac);
    await mac.key(188, ',', { metaKey: true });
    assert.deepEqual([up(mac.el('settings-modal')), stepsBack(mac)], [true, 0], 'Command+comma on the Mac, as before');
    mac.run('closeSettings()'); await mac.key(188, ',', { ctrlKey: true });
    assert.deepEqual([up(mac.el('settings-modal')), stepsBack(mac)], [false, 1], 'and Ctrl+comma is not Settings there');
  }
});

test('a key pressed with Ctrl, Alt or the Windows key is the menu\'s or Windows\' own: the page\'s single keys leave it alone', async () => {
  const m = await windows(); await playing(m);
  // Ctrl+M minimizes, Ctrl+Shift+M is Mini Player, Ctrl+. stops, Ctrl+Shift+I opens the tools, Alt+F4 closes, Win+M shows the desktop…
  for (const [code, key, more] of [[77, 'm', { ctrlKey: true }], [77, 'M', { ctrlKey: true, shiftKey: true }], [190, '.', { ctrlKey: true }], [73, 'I', { ctrlKey: true, shiftKey: true }],
    [86, 'v', { ctrlKey: true }], [32, ' ', { altKey: true }], [37, 'ArrowLeft', { altKey: true }], [39, 'ArrowRight', { ctrlKey: true }], [70, 'f', { altKey: true }], [115, 'F4', { altKey: true }],
    [77, 'm', { metaKey: true }]]) await m.key(code, key, more);
  assert.deepEqual(m.log, [], 'no mute, no frame step, no seek, no pause, no stats');
  assert.equal(up(m.el('stats-panel')), false);
  // Without the modifier they are the page's, as on the Mac.
  await m.key(77, 'm'); await m.key(190, '.');
  assert.deepEqual([m.calls('player.setMuted'), m.calls('player.command')], [[[true]], [['frame-step']]]);
  // Its own Ctrl keys still work: Ctrl+D shows the debug panel.
  await m.key(68, 'd', { ctrlKey: true });
  assert.equal(up(m.el('debug')), true);
  // Typing is not a shortcut either way.
  m.forget(); const field = m.el('set-cast-hosts'); field.focus(); await m.key(77, 'm');
  assert.deepEqual(m.calls('player.setMuted'), []);
});

test('Alt+Enter is full screen on Windows; on the Mac it is not', async () => {
  const m = await windows(); await playing(m);
  await m.key(13, 'Enter', { altKey: true });
  assert.deepEqual(m.calls('fullscreen.toggle'), [[]]);
  m.forget(); await m.key(13, 'Enter');
  assert.deepEqual(m.calls('fullscreen.toggle'), [], 'Enter alone is not');
  for (const mac of await macs()) {
    await playing(mac); await mac.key(13, 'Enter', { altKey: true });
    assert.deepEqual(mac.calls('fullscreen.toggle'), []);
  }
});

test('Ctrl+H turns hardware decoding off and back to what the player on that platform starts with', async () => {
  const m = await windows(); await playing(m);
  await m.key(72, 'h', { ctrlKey: true }); await m.key(72, 'h', { ctrlKey: true });
  assert.deepEqual(m.calls('player.setHwdec'), [['no'], ['auto-safe']], 'the Windows player starts with auto-safe (mpv_addon_win.cc)');
  for (const mac of await macs()) {
    await playing(mac); await mac.key(72, 'h', { ctrlKey: true }); await mac.key(72, 'h', { ctrlKey: true });
    assert.deepEqual(mac.calls('player.setHwdec'), [['no'], ['auto-copy']]);
  }
  assert.match(fs.readFileSync(path.join(__dirname, '../native/mpv/win/mpv_addon_win.cc'), 'utf8'), /SetOpt\("hwdec", "auto-safe"\)/);
});

// ---- files on this computer ----
test('a Windows path opens as a file of this computer: its name is the title, and its folder is known', async () => {
  for (const [file, title] of [['C:\\Films\\Show\\Show.S01E01.mkv', 'Show.S01E01'], ['\\\\nas\\films\\A Film (2020).mkv', 'A Film (2020)'], ['D:/Films/50% Off.mp4', '50% Off']]) {
    const m = await windows(); m.run('routeSource(' + JSON.stringify(file) + ')'); await m.settle();
    assert.deepEqual(m.calls('player.load').map((c) => c[0]), [file], 'it is opened as it is');
    assert.equal(m.el('player-title').textContent, title);
    assert.equal(m.run('currentLocalPath'), file, 'next episode, thumbnails and online subtitles go by this');
    assert.deepEqual(m.calls('torrent.add').concat(m.calls('player.openSite')), []);
  }
  for (const mac of await macs()) {
    mac.run("routeSource('C:\\\\Films\\\\A.mkv')"); await mac.settle();
    assert.equal(mac.run('currentLocalPath'), null, 'on the Mac that is not a path, as before');
  }
});

test('files chosen in the Open dialog on Windows queue by their names', async () => {
  const files = ['C:\\Films\\Show\\Show.S01E01.mkv', 'C:\\Films\\Show\\Show.S01E02.mkv'];
  const m = await windows({ 'dialog.openFile': () => ({ canceled: false, filePaths: files }) });
  await m.click(m.el('open-file'));
  assert.deepEqual(m.calls('player.load').map((c) => c[0]), [files[0]]);
  m.run('renderPlaylistMenu()');
  assert.deepEqual(m.el('playlist-list').querySelectorAll('.pl-name').map((n) => n.textContent), ['Show.S01E01', 'Show.S01E02']);
  assert.equal(up(m.el('btn-next')), true, 'two files are a queue');
});

// The TV's list of a folder's episodes names each file by the folder and its name. Main gives the next episode as
// path.join(folder, name); the page must make the same string, or one file has two places in the history.
test('a file picked from a folder\'s list is named as main names it: path.join, on Windows', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
  const a = source.indexOf('async function episodeList()'), b = source.indexOf('\n}\n', a);
  assert.ok(a >= 0 && b > a);
  const pick = async (platform, file, name) => {
    const P = platform === 'win32' ? path.win32 : path.posix, opened = [];
    const ctx = { torrentQueue: [], torrentIdx: -1, queueEpisodes: () => null, currentLocalPath: file, PLATFORM: platform, SpritzLocalPath: require('../src/renderer/local-path'),
      soda: { fsSiblings: async () => ({ dir: P.dirname(file), files: [P.basename(file), name], index: 0 }) }, routeSource: (p) => opened.push(p) }; // as main's fs:siblings answers
    vm.createContext(ctx); vm.runInContext(source.slice(a, b + 2), ctx);
    (await ctx.episodeList()).go(1);
    return [opened[0], P.join(P.dirname(file), name)];
  };
  for (const file of ['C:\\Films\\Show\\E01.mkv', 'C:\\E01.mkv', 'C:/Films/Show/E01.mkv', 'C:\\Films/Show\\E01.mkv', 'C:\\Films\\\\Show\\E01.mkv', 'D:\\a b\\c.d\\E01.mkv',
    '\\\\nas\\films\\Show\\E01.mkv', '\\\\nas\\films\\E01.mkv', '/films/E01.mkv']) {
    const [got, mains] = await pick('win32', file, 'E02.mkv');
    assert.equal(got, mains, file);
  }
  for (const file of ['/Show/E01.mkv', '/Films/a\\b/E01.mkv']) {
    const [got, mains] = await pick('', file, 'E02.mkv');
    assert.equal(got, mains, 'the Mac, as before: ' + file);
  }
  assert.deepEqual(await pick('', '/E01.mkv', 'E02.mkv'), ['//E02.mkv', '/E02.mkv'], 'and exactly as before at the root of the disk, where it never was path.join');
});
