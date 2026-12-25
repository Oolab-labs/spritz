'use strict';
// A film or a link handed to Spritz on Windows. There is no open-file or open-url event there: Explorer and the
// browser start Spritz with the path or the link on its command line. Spritz not running: its own arguments.
// Spritz running: the arguments of a second process, which the first is handed in 'second-instance'.
// The command lines below are shaped as Windows and Chromium make them. main.js's own code reads them here
// (its open-source block, its second-instance handler and its start), told it is on Windows.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { fromArgv } = require('../src/main/open-args');
const MAIN = path.join(__dirname, '../src/main/main.js');
const src = fs.readFileSync(MAIN, 'utf8');
const slice = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return src.slice(a, b); };

const EXE = 'C:\\Program Files\\Spritz\\Spritz.exe';
const CHROMIUM = ['--allow-file-access-from-files', '--original-process-start-time=13370000000000000'];
const win = (argv, cwd) => fromArgv(argv.slice(1), { platform: 'win32', cwd });

// main.js, started with `argv` in `cwd`. Returns what the page is given to open, in order.
function started(platform, argv, cwd) {
  const opened = [], appOn = {}, ipcOn = {}; let ready = null, asked = 0;
  const ctx = {
    require: require('module').createRequire(MAIN), process: { platform, argv, cwd: () => { asked++; return cwd; } },
    app: { on: (ev, fn) => { appOn[ev] = fn; }, isReady: () => true, whenReady: () => ({ then: (fn) => { ready = fn; } }) },
    ipcMain: { on: (ch, fn) => { ipcOn[ch] = fn; } }, send: (channel, payload) => opened.push(payload.src),
    mainWindow: { isMinimized: () => false, restore() {}, focus() {} }, createMainWindow() {}, buildMenu() {}, startReceivers() {}
  };
  vm.createContext(ctx);
  vm.runInContext(slice('  let pendingOpen = null, rendererReady = false;', '\n  function createMainWindow() {') + slice('  app.whenReady()', '\n'), ctx);
  ipcOn['renderer:ready']();
  ready();
  return { opened, cwdAsked: () => asked, again: (argv2, cwd2) => appOn['second-instance']({}, argv2, cwd2) };
}

// ---- Spritz was not running

test('Windows: a film opened from Explorer, in a folder with spaces', () => {
  const film = 'C:\\Users\\Ann Lee\\Videos\\My Film (2019).mkv';
  assert.deepEqual(started('win32', [EXE, film], 'C:\\Windows\\System32').opened, [film]);
});

test('Windows: a magnet link and a spritz link from the browser', () => {
  const magnet = 'magnet:?xt=urn:btih:c12fe1c06bba254a9dc9f519b335aa7c1367a88a&dn=A+Film&tr=udp%3A%2F%2Ftracker.example%3A80';
  assert.deepEqual(started('win32', [EXE, magnet], 'C:\\Windows\\System32').opened, [magnet]);
  assert.deepEqual(started('win32', [EXE, 'spritz://open?x=1'], 'C:\\Windows\\System32').opened, ['spritz://open?x=1']);
  assert.deepEqual(started('win32', [EXE, 'https://films.example/watch/1'], 'C:\\').opened, ['https://films.example/watch/1']);
});

test('Windows: started with nothing to open, or with nothing Spritz opens', () => {
  assert.deepEqual(started('win32', [EXE], 'C:\\').opened, []);
  assert.deepEqual(started('win32', [EXE, ...CHROMIUM, 'C:\\notes\\readme.txt', '--flag'], 'C:\\').opened, []);
  // The program's own name is not an argument, even when it ends like a film.
  assert.deepEqual(started('win32', ['D:\\tools\\play.ts', '.'], 'D:\\src\\spritz').opened, []);
});

test('Windows: a switch is never a film, even one whose value ends like one', () => {
  const s = started('win32', [EXE, '--log-net-log=C:\\logs\\net.ts', '--proxy-pac-url=https://proxy.example/list.m3u', '-x.mkv', 'D:\\Films\\a.mkv'], 'C:\\');
  assert.deepEqual(s.opened, ['D:\\Films\\a.mkv']);
  assert.equal(win([EXE, '--log-net-log=C:\\logs\\net.ts']), undefined);
});

test('Windows: a path that is not whole is made whole against the folder the launch was made in', () => {
  assert.deepEqual(started('win32', [EXE, 'film.mkv'], 'D:\\Films').opened, ['D:\\Films\\film.mkv']);
  assert.deepEqual(started('win32', [EXE, '..\\other\\b one.mp4'], 'D:\\Films\\new').opened, ['D:\\Films\\other\\b one.mp4']);
  assert.deepEqual(started('win32', [EXE, 'show/s01/e02.mkv'], 'E:\\TV').opened, ['E:\\TV\\show\\s01\\e02.mkv']);
  assert.deepEqual(started('win32', [EXE, '\\Films\\a.mkv'], 'D:\\somewhere').opened, ['D:\\Films\\a.mkv'], 'rooted, but on no drive: the drive of that folder');
  // From a checkout: electron.exe, the app's folder, then the film.
  assert.deepEqual(started('win32', ['C:\\src\\spritz\\node_modules\\electron\\dist\\electron.exe', '.', 'clip.webm'], 'C:\\src\\spritz').opened, ['C:\\src\\spritz\\clip.webm']);
});

test('Windows: a whole path and an address are passed on as they are', () => {
  for (const whole of ['C:\\Films\\a.mkv', '\\\\nas\\films\\Show\\e01.mkv', 'Z:\\a b\\c.torrent']) assert.equal(win([EXE, whole], 'D:\\x'), whole);
  for (const address of ['magnet:?xt=urn:btih:abc', 'spritz://x', 'https://x.example/a.mkv', 'http://10.0.0.2:8080/a.ts', 'file:///C:/Films/a%20b.mkv']) assert.equal(win([EXE, address], 'D:\\x'), address);
  const s = started('win32', [EXE, 'C:\\Films\\a.mkv'], 'D:\\x');
  assert.equal(s.cwdAsked() <= 1, true);
  assert.equal(win([EXE, 'film.mkv']), 'film.mkv', 'with no folder known, it is left alone rather than guessed');
  assert.equal(win([EXE, 'film.mkv'], () => { throw new Error('gone'); }), 'film.mkv');
});

// ---- Spritz was running

test('Windows: a second launch hands its film to the running app, whole', () => {
  const s = started('win32', [EXE], 'C:\\');
  s.again([EXE, ...CHROMIUM, 'C:\\Users\\Ann Lee\\Videos\\Next.mkv'], 'C:\\Windows\\System32');
  s.again([EXE, ...CHROMIUM, 'show\\e02.mkv'], 'E:\\TV');   // from a terminal in another folder than the app's
  s.again([EXE, ...CHROMIUM, 'magnet:?xt=urn:btih:abc'], 'C:\\Windows\\System32');
  s.again([EXE, ...CHROMIUM], 'C:\\');                      // started again with nothing: only brought forward
  assert.deepEqual(s.opened, ['C:\\Users\\Ann Lee\\Videos\\Next.mkv', 'E:\\TV\\show\\e02.mkv', 'magnet:?xt=urn:btih:abc']);
});

// ---- the Mac: what it read before, it reads now

test('the Mac: the first argument that is a link or ends like a film, and nothing more is done to it', () => {
  const mac = (argv, cwd) => fromArgv(argv, { platform: 'darwin', cwd });
  assert.equal(mac(['/Films/a.mkv']), '/Films/a.mkv');
  assert.equal(mac(['.', 'film.mkv'], '/Users/k/Films'), 'film.mkv', 'not made whole');
  assert.equal(mac(['--log-net-log=/tmp/net.ts', '/Films/a.mkv']), '--log-net-log=/tmp/net.ts', 'the same switch is still taken there, as it was');
  assert.equal(mac(['-psn_0_12345', 'magnet:?xt=urn:btih:abc']), 'magnet:?xt=urn:btih:abc');
  assert.equal(mac(['notes.txt']), undefined);
  assert.equal(mac(undefined), undefined);
  assert.equal(mac(['', null, 'SPRITZ://x']), 'SPRITZ://x');
  // And through main.js: the folder is never even asked for.
  const s = started('darwin', ['/Applications/Spritz.app/Contents/MacOS/Spritz', 'film.mkv'], '/Users/k/Films');
  s.again(['/Applications/Spritz.app/Contents/MacOS/Spritz', 'b.mkv'], '/Users/k/Other');
  assert.deepEqual([s.opened, s.cwdAsked()], [['film.mkv', 'b.mkv'], 0]);
});

// The kinds of file the package says Spritz opens, wherever the package says it (for the Mac today; for Windows
// once its installer registers them). One the command line refused would start Spritz and open nothing.
test('every kind of file the system is told Spritz opens is one the command line takes', () => {
  const build = require('../package.json').build;
  const exts = [build, build.mac, build.win].flatMap((b) => (b && b.fileAssociations) || []).flatMap((a) => a.ext);
  assert.ok(exts.length >= 15);
  for (const ext of exts) assert.equal(win([EXE, 'C:\\x\\name.' + ext.toUpperCase()]), 'C:\\x\\name.' + ext.toUpperCase(), ext);
});
