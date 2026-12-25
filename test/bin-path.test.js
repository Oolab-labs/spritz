'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { resolveBin } = require('../src/main/bin-path');

const RES = '/Applications/Spritz.app/Contents/Resources';
const has = (...paths) => (p) => paths.includes(p);
// The Mac's rules, whatever machine the suite runs on (it runs on Windows too).
const mac = (o) => ({ platform: 'darwin', ...o });

// A packaged app must never borrow Homebrew's copy: on the build machine that hides a broken
// package, and elsewhere the "fallback" does not exist anyway.
test('packaged: bundled binary is used', () => {
  assert.strictEqual(resolveBin('ffmpeg', mac({ packaged: true, resourcesPath: RES, exists: has(RES + '/bin/ffmpeg', '/opt/homebrew/bin/ffmpeg') })), RES + '/bin/ffmpeg');
});

test('packaged: missing bundled binary does NOT fall back to Homebrew or system', () => {
  assert.strictEqual(resolveBin('yt-dlp', mac({ packaged: true, resourcesPath: RES, exists: has('/opt/homebrew/bin/yt-dlp', '/usr/bin/yt-dlp') })), RES + '/bin/yt-dlp');
});

test('development: Homebrew then system then bare name', () => {
  assert.strictEqual(resolveBin('ffmpeg', mac({ packaged: false, resourcesPath: '/x', exists: has('/opt/homebrew/bin/ffmpeg') })), '/opt/homebrew/bin/ffmpeg');
  assert.strictEqual(resolveBin('ffmpeg', mac({ packaged: false, resourcesPath: '/x', exists: has('/x/bin/ffmpeg', '/opt/homebrew/bin/ffmpeg') })), '/x/bin/ffmpeg');
  assert.strictEqual(resolveBin('nope', mac({ packaged: false, resourcesPath: undefined, exists: has() })), 'nope');
});

test('isPackaged: Electron without defaultApp only', () => {
  const { isPackaged } = require('../src/main/bin-path');
  assert.strictEqual(isPackaged({ versions: { electron: '42.9.0' } }), true);
  assert.strictEqual(isPackaged({ versions: { electron: '42.9.0' }, defaultApp: true }), false);
  assert.strictEqual(isPackaged({ versions: {} }), false);
});

// Windows: the programs are name.exe, under resources\bin when packaged. There is no Homebrew to borrow from;
// a checkout's own bin\ (build/fetch-win-deps.js) stands in for it in development.
const WRES = 'C:\\Program Files\\Spritz\\resources';
const win = (o) => ({ platform: 'win32', ...o });

test('Windows, packaged: the bundled .exe, and nothing else', () => {
  assert.strictEqual(resolveBin('ffmpeg', win({ packaged: true, resourcesPath: WRES, exists: has() })), WRES + '\\bin\\ffmpeg.exe');
  assert.strictEqual(resolveBin('yt-dlp', win({ packaged: true, resourcesPath: WRES, devRoot: 'D:\\src\\spritz', exists: has('D:\\src\\spritz\\bin\\yt-dlp.exe') })), WRES + '\\bin\\yt-dlp.exe');
});

test("Windows, development: the checkout's bin, then the bare name for PATH", () => {
  const dev = 'D:\\src\\spritz';
  assert.strictEqual(resolveBin('ffprobe', win({ packaged: false, resourcesPath: 'D:\\e\\resources', devRoot: dev, exists: has(dev + '\\bin\\ffprobe.exe') })), dev + '\\bin\\ffprobe.exe');
  assert.strictEqual(resolveBin('ffprobe', win({ packaged: false, resourcesPath: 'D:\\e\\resources', devRoot: dev, exists: has() })), 'ffprobe');
  // A Mac path is never tried on Windows, even if something answers for it.
  assert.strictEqual(resolveBin('ffmpeg', win({ packaged: false, resourcesPath: undefined, exists: has('/opt/homebrew/bin/ffmpeg') })), 'ffmpeg');
});
