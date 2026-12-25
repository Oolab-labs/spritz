'use strict';
// On Windows the packaged app has no console, so every console program it starts (ffmpeg, ffprobe, yt-dlp:
// one per probe, per scrubber thumbnail, per cast) gets a visible console window of its own unless the call
// says windowsHide. None of the 28 calls does. win-hide-children.js adds it to all of them at once, by
// replacing the four functions that start a program. Here: every shape of call Node documents, with a
// stand-in for child_process that records what it was given, and then with Node's own functions.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), util = require('util');
const real = require('child_process');
const { install } = require('../src/main/win-hide-children');

function fake() {
  const calls = [];
  const cp = {};
  for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'fork']) {
    cp[name] = function (...args) { calls.push({ name, args, self: this }); return name + ' result'; };
  }
  return { cp, calls, last: () => calls[calls.length - 1].args };
}
const HIDE = { windowsHide: true };
const cb = () => {};

test('no options: they are added, where Node reads them', () => {
  const f = fake(); install(f.cp);
  for (const name of ['spawn', 'spawnSync', 'execFileSync', 'execFile']) {
    f.cp[name]('ffmpeg'); assert.deepEqual(f.last(), ['ffmpeg', undefined, HIDE], name + '(file)');
    f.cp[name]('ffmpeg', ['-i', 'a.mkv']); assert.deepEqual(f.last(), ['ffmpeg', ['-i', 'a.mkv'], HIDE], name + '(file, args)');
    f.cp[name]('ffmpeg', undefined, undefined); assert.deepEqual(f.last(), ['ffmpeg', undefined, HIDE], name + '(file, undefined, undefined)');
  }
});

test('options without windowsHide: a copy with it, and the caller\'s own object untouched', () => {
  const f = fake(); install(f.cp);
  for (const name of ['spawn', 'spawnSync', 'execFileSync', 'execFile']) {
    const mine = { timeout: 8000, stdio: ['ignore', 'pipe', 'pipe'] };
    f.cp[name]('ffprobe', ['x'], mine);
    assert.deepEqual(f.last(), ['ffprobe', ['x'], { timeout: 8000, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }], name);
    assert.notEqual(f.last()[2], mine);
    assert.deepEqual(mine, { timeout: 8000, stdio: ['ignore', 'pipe', 'pipe'] }, 'one options object may serve many calls');
    // The argument list left out: the options are second.
    f.cp[name]('ffprobe', { cwd: 'C:\\x' }); assert.deepEqual(f.last(), ['ffprobe', { cwd: 'C:\\x', windowsHide: true }], name + '(file, options)');
    // No argument list, options third.
    f.cp[name]('ffprobe', null, { cwd: 'C:\\x' }); assert.deepEqual(f.last(), ['ffprobe', null, { cwd: 'C:\\x', windowsHide: true }], name + '(file, null, options)');
  }
});

test('a caller that says either way is left alone', () => {
  const f = fake(); install(f.cp);
  for (const name of ['spawn', 'spawnSync', 'execFileSync', 'execFile']) {
    for (const said of [false, true]) {
      const mine = { windowsHide: said, timeout: 5 };
      f.cp[name]('yt-dlp', ['-g'], mine); assert.equal(f.last()[2], mine, name + ' ' + said);
      f.cp[name]('yt-dlp', mine); assert.equal(f.last()[1], mine);
    }
  }
});

test('execFile with a callback: in each place a callback may stand', () => {
  const f = fake(); install(f.cp);
  f.cp.execFile('arp', cb); assert.deepEqual(f.last(), ['arp', HIDE, cb]);
  f.cp.execFile('arp', ['-a'], cb); assert.deepEqual(f.last(), ['arp', ['-a'], HIDE, cb]);
  f.cp.execFile('arp', ['-a'], { timeout: 2000 }, cb); assert.deepEqual(f.last(), ['arp', ['-a'], { timeout: 2000, windowsHide: true }, cb]);
  f.cp.execFile('arp', { timeout: 2000 }, cb); assert.deepEqual(f.last(), ['arp', { timeout: 2000, windowsHide: true }, cb]);
  f.cp.execFile('arp', ['-a'], null, cb); assert.deepEqual(f.last(), ['arp', ['-a'], HIDE, cb], 'null options mean none to execFile');
  f.cp.execFile('arp', ['-a'], undefined, cb); assert.deepEqual(f.last(), ['arp', ['-a'], HIDE, cb]);
  f.cp.execFile('arp', null, cb); assert.deepEqual(f.last(), ['arp', null, HIDE, cb]);
  f.cp.execFileSync('arp', ['-a'], null); assert.deepEqual(f.last(), ['arp', ['-a'], HIDE], 'and to execFileSync');
});

test('what Node would refuse reaches Node as it was', () => {
  const f = fake(); install(f.cp);
  const same = (name, ...args) => { f.cp[name](...args); assert.deepEqual(f.last(), args, name + ' ' + util.inspect(args)); };
  same('spawn', 'ffmpeg', ['a'], null);            // spawn refuses null options
  same('spawnSync', 'ffmpeg', ['a'], null);
  same('spawn', 'ffmpeg', 'not a list');           // nor is a string an argument list
  same('spawn', 'ffmpeg', ['a'], 'not options');
  same('spawn', 'ffmpeg', ['a'], ['a list']);
  same('spawn', 'ffmpeg', ['a'], cb);              // only execFile takes a callback
  same('spawnSync', 'ffmpeg', cb);
  same('execFileSync', 'ffmpeg', ['a'], cb);
  same('execFile', 'ffmpeg', ['a'], 42, cb);
  f.cp.spawn(); assert.deepEqual(f.last(), [undefined, undefined, HIDE], 'no file: Node still gets to say so');
});

test('the result, `this` and the function\'s own name come through; nothing else is replaced', () => {
  const f = fake(), { exec, fork } = f.cp;
  const before = { spawn: f.cp.spawn, execFile: f.cp.execFile };
  assert.equal(install(f.cp), f.cp);
  assert.equal(f.cp.exec, exec); assert.equal(f.cp.fork, fork);
  assert.notEqual(f.cp.spawn, before.spawn);
  assert.equal(f.cp.spawn('x'), 'spawn result');
  assert.equal(f.calls[0].self, f.cp);
  assert.equal(f.cp.spawn.name, before.spawn.name); assert.equal(f.cp.spawn.length, before.spawn.length);
  // Installed once, however often it is asked.
  const once = f.cp.spawn; install(f.cp); assert.equal(f.cp.spawn, once);
  // A stand-in that has only some of the four (a test's child_process) is taken as it is.
  const partial = { spawn() { return 1; } }; install(partial);
  assert.deepEqual(Object.keys(partial), ['spawn']);
});

test('the options object keeps what it inherits', () => {
  const f = fake(); install(f.cp);
  const base = { cwd: 'C:\\films' }, mine = Object.assign(Object.create(base), { timeout: 3 });
  f.cp.spawn('ffmpeg', [], mine);
  const got = f.last()[2];
  assert.equal(got.cwd, 'C:\\films'); assert.equal(got.timeout, 3); assert.equal(got.windowsHide, true);
  const bare = Object.assign(Object.create(null), { timeout: 3 });
  f.cp.spawn('ffmpeg', [], bare); assert.equal(Object.getPrototypeOf(f.last()[2]), null);
});

// util.promisify(execFile) is not execFile with a callback added: Node hangs a function of its own on it, which
// resolves with { stdout, stderr }. A replacement without one would make promisify resolve with stdout alone.
test('util.promisify(execFile) still resolves with stdout and stderr, and hides its window too', async () => {
  const seen = [];
  const cp = { execFile: function execFile() {} };
  cp.execFile[util.promisify.custom] = (...args) => { seen.push(args); return Promise.resolve({ stdout: 'out', stderr: 'err' }); };
  install(cp);
  const run = util.promisify(cp.execFile);
  assert.deepEqual(await run('ffprobe', ['a.mkv']), { stdout: 'out', stderr: 'err' });
  assert.deepEqual(seen[0], ['ffprobe', ['a.mkv'], HIDE]);
  await run('ffprobe', ['a.mkv'], { timeout: 9 }); assert.deepEqual(seen[1], ['ffprobe', ['a.mkv'], { timeout: 9, windowsHide: true }]);
  await run('ffprobe'); assert.deepEqual(seen[2], ['ffprobe', undefined, HIDE]);
});

// Node's own four, through the replacement, in every shape: each call must still be one Node accepts and
// must answer as it did. (Off Windows the option does nothing; on the Windows runner it is in effect.)
test('Node accepts every rewritten call and answers as before', async () => {
  const cp = install({ spawn: real.spawn, spawnSync: real.spawnSync, execFile: real.execFile, execFileSync: real.execFileSync });
  const node = process.execPath, say = ['-e', 'process.stdout.write("hi " + process.cwd().length)'], here = String('hi ' + process.cwd().length);
  const out = (child) => new Promise((done, fail) => { let s = ''; child.stdout.on('data', (d) => { s += d; }); child.on('error', fail); child.on('close', () => done(s)); });

  assert.equal(await out(cp.spawn(node, say)), here);
  assert.equal(await out(cp.spawn(node, say, { cwd: process.cwd() })), here);
  assert.equal(await out(cp.spawn(node, say, { windowsHide: false })), here);
  assert.equal(cp.spawnSync(node, say).stdout.toString(), here);
  assert.equal(cp.spawnSync(node, say, { encoding: 'utf8' }).stdout, here);
  assert.equal(cp.execFileSync(node, say).toString(), here);
  assert.equal(cp.execFileSync(node, say, { encoding: 'utf8' }), here);
  assert.equal(cp.execFileSync(node, say, null).toString(), here);
  const viaCallback = (...args) => new Promise((done, fail) => cp.execFile(...args, (e, stdout) => e ? fail(e) : done(String(stdout))));
  assert.equal(await viaCallback(node, say), here);
  assert.equal(await viaCallback(node, say, { timeout: 20000 }), here);
  assert.equal(await viaCallback(node, say, null), here);
  assert.deepEqual(await util.promisify(cp.execFile)(node, say), { stdout: here, stderr: '' });
  // With no argument list: node then runs what it reads on its input.
  const script = 'process.stdout.write("typed")';
  const typed = (child) => { child.stdin.end(script); return out(child); };
  assert.equal(await typed(cp.spawn(node)), 'typed');
  assert.equal(await typed(cp.spawn(node, { cwd: process.cwd() })), 'typed');
  assert.equal(cp.spawnSync(node, { input: script, encoding: 'utf8' }).stdout, 'typed');
  assert.equal(cp.execFileSync(node, { input: script, encoding: 'utf8' }), 'typed');
  assert.equal(await new Promise((done, fail) => { cp.execFile(node, (e, stdout) => e ? fail(e) : done(stdout)).stdin.end(script); }), 'typed');
  assert.equal(await new Promise((done, fail) => { cp.execFile(node, { timeout: 20000 }, (e, stdout) => e ? fail(e) : done(stdout)).stdin.end(script); }), 'typed');
  // And what Node refused, it still refuses.
  assert.throws(() => cp.spawn(node, say, null), { code: 'ERR_INVALID_ARG_TYPE' });
  assert.throws(() => cp.spawn(), { code: 'ERR_INVALID_ARG_TYPE' });
});

// It only helps if it runs before the modules that keep their own reference to spawn are loaded, and it must
// not run on the Mac at all.
test('main.js installs it first, on Windows only, on its own child_process', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  const line = main.split('\n').find((l) => l.includes("require('./win-hide-children')"));
  assert.ok(line, 'main.js installs it');
  assert.match(line, /process\.platform === 'win32'/);
  const at = main.indexOf(line);
  const earlier = main.slice(0, at).match(/require\('[^']+'\)/g) || [];
  assert.deepEqual(earlier, ["require('module')"], 'nothing but the compile cache is loaded before it');
  assert.ok(at < main.indexOf("require('electron')"));
});
