'use strict';

// Windows: Spritz can be CHOSEN for magnet links, and Settings has a button that asks for them.
//
// Electron's claim writes only the "open" command under the magnet key, which Windows obeys while nobody has
// chosen a program. With a torrent program chosen, Windows follows the choice, and Spritz was not in the list
// to choose from: it had never declared itself (win-registration.js). And nothing in the app asked.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { regFile, programOf, ensureRegistered } = require('../src/main/win-registration');
const { magnetStatus, claimMagnet, defaultAppsPage } = require('../src/main/url-schemes');

const EXE = 'C:\\Users\\K\\AppData\\Local\\Programs\\spritz\\Spritz.exe';
const INSTALLED = { platform: 'win32', argv: [EXE], execPath: EXE, cwd: () => 'C:\\Windows\\System32', env: { SystemRoot: 'C:\\Windows' } };
const CHECKOUT = { platform: 'win32', defaultApp: true, argv: ['C:\\dev\\node_modules\\electron\\dist\\electron.exe', '.'], execPath: 'C:\\dev\\node_modules\\electron\\dist\\electron.exe', cwd: () => 'C:\\dev\\spritz', env: {} };

// ---- the declaration ----

// The keys of a .reg text, each with its values.
function keys(text) {
  const out = {}; let at = null;
  for (const line of text.split('\r\n')) {
    const k = /^\[(.+)\]$/.exec(line);
    if (k) { at = out[k[1]] = {}; continue; }
    const v = /^(@|"(?:[^"\\]|\\.)*")="((?:[^"\\]|\\.)*)"$/.exec(line);
    if (v && at) at[v[1] === '@' ? '@' : JSON.parse(v[1])] = v[2].replace(/\\(["\\])/g, '$1');
  }
  return out;
}

test('Spritz declares itself as a program for magnet links, under the person\'s own keys', () => {
  const text = regFile(programOf(INSTALLED)), k = keys(text);
  assert.ok(text.startsWith('Windows Registry Editor Version 5.00\r\n'));
  assert.ok(Object.keys(k).every((name) => name.startsWith('HKEY_CURRENT_USER\\Software\\')), 'nothing outside HKCU\\Software');
  assert.equal(k['HKEY_CURRENT_USER\\Software\\RegisteredApplications'].Spritz, 'Software\\Spritz\\Capabilities');
  assert.equal(k['HKEY_CURRENT_USER\\Software\\Spritz\\Capabilities'].ApplicationName, 'Spritz');
  assert.ok(k['HKEY_CURRENT_USER\\Software\\Spritz\\Capabilities'].ApplicationDescription.length > 10);
  assert.deepEqual(k['HKEY_CURRENT_USER\\Software\\Spritz\\Capabilities\\URLAssociations'], { magnet: 'Spritz.magnet' });
  const cls = k['HKEY_CURRENT_USER\\Software\\Classes\\Spritz.magnet'];
  assert.equal(cls['URL Protocol'], '', 'Windows takes the class for a link type only with this value');
  assert.match(cls['@'], /^URL:/);
  assert.equal(k['HKEY_CURRENT_USER\\Software\\Classes\\Spritz.magnet\\shell\\open\\command']['@'], '"' + EXE + '" "%1"');
  assert.equal(k['HKEY_CURRENT_USER\\Software\\Classes\\Spritz.magnet\\DefaultIcon']['@'], EXE + ',0');
});

test('the magnet key itself is not in the declaration: that one is another program\'s until the person asks', () => {
  assert.ok(!Object.keys(keys(regFile(programOf(INSTALLED)))).some((k) => /\\Classes\\magnet(\\|$)/i.test(k)));
});

test('from a checkout the command names the app\'s folder before the link', () => {
  const k = keys(regFile(programOf(CHECKOUT)));
  assert.equal(k['HKEY_CURRENT_USER\\Software\\Classes\\Spritz.magnet\\shell\\open\\command']['@'], '"' + CHECKOUT.execPath + '" "C:\\dev\\spritz" "%1"');
});

test('a quote in a path cannot end the command early', () => {
  const k = keys(regFile({ exe: 'C:\\odd"name\\Spritz.exe' }));
  assert.equal(k['HKEY_CURRENT_USER\\Software\\Classes\\Spritz.magnet\\shell\\open\\command']['@'], '"C:\\oddname\\Spritz.exe" "%1"');
});

// reg.exe stood in for, and the disk real.
function world() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-reg-')), runs = [];
  // win32 paths are joined with '\\'; on the computer the suite runs on they are plain names inside `dir`.
  const real = (p) => path.join(dir, String(p).replace(/[\\/:]/g, '_'));
  const disk = { readFileSync: (p, e) => fs.readFileSync(real(p), e), writeFileSync: (p, d) => fs.writeFileSync(real(p), d), unlinkSync: (p) => fs.unlinkSync(real(p)) };
  const make = (fails) => (file, args, opts, cb) => { 
    if (args[0] === 'query') { w.asked.push(args); setImmediate(() => cb(w.gone ? new Error('unable to find the specified registry key or value') : null)); return; }
    runs.push({ file, args, opts, text: fs.readFileSync(real(args[1])) }); setImmediate(() => cb(fails ? new Error('access denied') : null)); };
  const w = { asked: [], gone: false };
  return Object.assign(w, { dir, runs, opts: (proc, fails = false) => ({ proc, userData: 'C:\\Users\\K\\AppData\\Roaming\\Spritz', fs: disk, execFile: make(fails), tmpdir: () => 'C:\\Temp' }) });
}

test('it is written by one run of reg.exe, with no window, as a file regedit would write', async () => {
  const w = world();
  assert.equal(await ensureRegistered(w.opts(INSTALLED)), 'written');
  assert.equal(w.runs.length, 1);
  const run = w.runs[0];
  assert.equal(run.file, 'C:\\Windows\\System32\\reg.exe');
  assert.equal(run.args[0], 'import');
  assert.equal(run.opts.windowsHide, true);
  assert.deepEqual([...run.text.subarray(0, 2)], [0xff, 0xfe], 'UTF-16 with its mark: a path with letters outside ASCII survives');
  assert.equal(run.text.subarray(2).toString('utf16le'), regFile(programOf(INSTALLED)));
  assert.equal(fs.readdirSync(w.dir).filter((f) => /\.reg$/.test(f)).length, 0, 'the temporary file is removed');
});

test('it is not written again while nothing has changed, and is when the program has moved', async () => {
  const w = world();
  await ensureRegistered(w.opts(INSTALLED));
  assert.equal(await ensureRegistered(w.opts(INSTALLED)), 'same');
  assert.equal(w.runs.length, 1);
  const moved = { ...INSTALLED, execPath: 'D:\\Apps\\Spritz\\Spritz.exe', argv: ['D:\\Apps\\Spritz\\Spritz.exe'] };
  assert.equal(await ensureRegistered(w.opts(moved)), 'written');
  assert.equal(w.runs.length, 2);
});

test('an update or a reinstall that took it away is noticed at the next start', async () => {
  const w = world(); await ensureRegistered(w.opts(INSTALLED));
  w.gone = true;
  assert.equal(await ensureRegistered(w.opts(INSTALLED)), 'written'); assert.equal(w.runs.length, 2);
  assert.deepEqual(w.asked[0], ['query', 'HKCU\\Software\\RegisteredApplications', '/v', 'Spritz']);
});

test('a failed write is tried again at the next start, and never stops a start', async () => {
  const w = world();
  assert.equal(await ensureRegistered(w.opts(INSTALLED, true)), 'failed');
  assert.equal(await ensureRegistered(w.opts(INSTALLED)), 'written');
  assert.equal(await ensureRegistered({ proc: INSTALLED, userData: 'x', fs: { readFileSync() { throw new Error('no'); }, writeFileSync() { throw new Error('disk full'); } }, execFile() { throw new Error('unreached'); }, tmpdir: () => 'C:\\Temp' }), 'failed');
});

test('nothing is written on the Mac', async () => {
  const w = world();
  assert.equal(await ensureRegistered(w.opts({ platform: 'darwin', argv: [], execPath: '/Applications/Spritz.app' })), 'not windows');
  assert.equal(w.runs.length, 0);
});

// ---- who has magnet links, and asking for them ----

function app({ handler = '', name = 'Spritz', keyOurs = false, afterClaim, broken = false } = {}) {
  const calls = []; let now = handler;
  return { calls, getName: () => name,
    getApplicationNameForProtocol: (u) => { calls.push(['whose?', u]); if (broken) throw new Error('registry'); return now; },
    isDefaultProtocolClient: (...a) => { calls.push(['key ours?', ...a]); return keyOurs; },
    setAsDefaultProtocolClient: (...a) => { calls.push(['claim', ...a]); if (afterClaim !== undefined) now = afterClaim; return true; } };
}
const shell = () => { const opened = []; return { opened, openExternal: async (u) => { opened.push(u); } }; };

test('the status names the program that has magnet links, and knows Spritz by its name', () => {
  assert.deepEqual(magnetStatus(app({ handler: 'qBittorrent' }), INSTALLED), { windows: true, handler: 'qBittorrent', ours: false, known: true });
  assert.deepEqual(magnetStatus(app({ handler: 'Spritz' }), INSTALLED), { windows: true, handler: 'Spritz', ours: true, known: true });
  assert.deepEqual(magnetStatus(app({ handler: '' }), INSTALLED), { windows: true, handler: '', ours: false, known: true });
  assert.equal(magnetStatus(app({ broken: true }), INSTALLED).known, false);
  assert.equal(magnetStatus(app({ handler: 'Spritz' }), { platform: 'darwin' }).windows, false);
});

test('from a checkout the program is called Electron, and is ours only if the magnet key is', () => {
  assert.equal(magnetStatus(app({ handler: 'Electron', keyOurs: true }), CHECKOUT).ours, true);
  assert.equal(magnetStatus(app({ handler: 'Electron', keyOurs: false }), CHECKOUT).ours, false, 'another Electron program');
});

test('asking where nobody has chosen: the claim is enough, and Windows\' Settings are not opened', async () => {
  const a = app({ handler: 'qBittorrent', afterClaim: 'Spritz' }), s = shell();
  const r = await claimMagnet(a, { proc: INSTALLED, shell: s, release: '10.0.19045' });
  assert.deepEqual(a.calls.filter((c) => c[0] === 'claim'), [['claim', 'magnet']]);
  assert.deepEqual(r, { windows: true, handler: 'Spritz', ours: true, known: true, settings: false });
  assert.deepEqual(s.opened, []);
});

test('asking where a program has been chosen: Windows keeps to it, so its Settings are opened for the person', async () => {
  const a = app({ handler: 'qBittorrent' }), s = shell(); // the claim changes nothing
  const r = await claimMagnet(a, { proc: INSTALLED, shell: s, release: '10.0.19045' });
  assert.deepEqual(r, { windows: true, handler: 'qBittorrent', ours: false, known: true, settings: true });
  assert.deepEqual(s.opened, ['ms-settings:defaultapps']);
});

test('Windows 11 has a page for one program; Windows 10 has the list', () => {
  assert.equal(defaultAppsPage('10.0.19045'), 'ms-settings:defaultapps');
  assert.equal(defaultAppsPage('10.0.22631'), 'ms-settings:defaultapps?registeredAppUser=Spritz');
  assert.equal(defaultAppsPage(''), 'ms-settings:defaultapps');
});

test('Settings that will not open are said so, not thrown', async () => {
  const r = await claimMagnet(app({ handler: 'qBittorrent' }), { proc: INSTALLED, shell: { openExternal: async () => { throw new Error('no handler'); } }, release: '10.0.19045' });
  assert.equal(r.settings, false);
  assert.equal(r.ours, false);
});

test('asking does nothing on the Mac', async () => {
  const a = app({ handler: 'Transmission' }), s = shell();
  assert.equal((await claimMagnet(a, { proc: { platform: 'darwin' }, shell: s })).windows, false);
  assert.deepEqual(a.calls, []); assert.deepEqual(s.opened, []);
});

// ---- the wiring, and the uninstaller ----

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('the window can ask, main answers, and a start declares Spritz on Windows only', () => {
  const main = read('src/main/main.js'), preload = read('src/preload/preload.js');
  assert.match(main, /ipcMain\.handle\('magnet:status'/);
  assert.match(main, /ipcMain\.handle\('magnet:claim'/);
  assert.match(main, /if \(process\.platform === 'win32'\) \{\s*try \{ require\('\.\/win-registration'\)\.ensureRegistered\(/);
  assert.match(preload, /magnet: \{ status: \(\) => ipcRenderer\.invoke\('magnet:status'\), claim: \(\) => ipcRenderer\.invoke\('magnet:claim'\) \}/);
});

test('the Settings row is in the page, out of sight until the page knows it is on Windows', () => {
  const html = read('src/renderer/index.html'), js = read('src/renderer/renderer.js');
  assert.match(html, /<div class="setting-row hidden" id="row-magnet">/);
  assert.match(html, /<button class="btn hidden" id="set-magnet" type="button">Use Spritz<\/button>/);
  assert.match(js, /function refreshMagnetState\(\) \{\s*if \(PLATFORM !== 'win32' \|\| !soda\.magnet\) return;/);
});

test('uninstalling takes the declaration away, and the magnet and spritz commands only where they are this copy\'s', () => {
  const nsh = read('build/installer.nsh'), pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.build.nsis.include, 'build/installer.nsh');
  assert.match(nsh, /!macro customUnInstall/);
  for (const line of ['DeleteRegKey HKCU "Software\\Classes\\Spritz.magnet"', 'DeleteRegKey HKCU "Software\\Spritz\\Capabilities"', 'DeleteRegValue HKCU "Software\\RegisteredApplications" "Spritz"']) assert.ok(nsh.includes(line), line);
  for (const scheme of ['magnet', 'spritz']) {
    const at = nsh.indexOf('ReadRegStr $0 HKCU "Software\\Classes\\' + scheme + '\\shell\\open\\command" ""');
    assert.ok(at > 0, scheme);
    assert.match(nsh.slice(at, at + 260), new RegExp('\\$\\{If\\} \\$0 == \'"\\$INSTDIR\\\\\\$\\{APP_EXECUTABLE_FILENAME\\}" "%1"\'\\s+DeleteRegKey HKCU "Software\\\\Classes\\\\' + scheme + '"'));
  }
});
