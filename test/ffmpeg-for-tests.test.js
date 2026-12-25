'use strict';
// Where the tests look for an ffmpeg to run (test/helpers/ffmpeg.js). Each test used to carry the Mac's three places,
// so on Windows every one of them skipped. Both computers' places are checked here, whichever one runs the suite.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { tool, bundled } = require('./helpers/ffmpeg');

test('ffmpeg for a test: the Mac\'s three places, in their old order; on Windows the checkout\'s own bin', () => {
  const only = (...there) => (p) => there.includes(p);
  const mac = (exists) => ({ platform: 'darwin', root: '/src/spritz', exists }), win = (exists) => ({ platform: 'win32', root: 'D:\\src\\spritz', exists });
  assert.equal(tool('ffmpeg', mac(only('/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg'))), '/usr/local/bin/ffmpeg');
  assert.equal(tool('ffmpeg', mac(only('/usr/bin/ffmpeg', '/opt/homebrew/bin/ffmpeg'))), '/opt/homebrew/bin/ffmpeg');
  assert.equal(tool('ffprobe', mac(only('/usr/bin/ffprobe'))), '/usr/bin/ffprobe');
  assert.equal(tool('ffmpeg', mac(only('/src/spritz/bin/ffmpeg'))), undefined, 'a fixture is not made with the checkout\'s build on the Mac: it never was');
  assert.equal(tool('ffmpeg', win(only('D:\\src\\spritz\\bin\\ffmpeg.exe'))), 'D:\\src\\spritz\\bin\\ffmpeg.exe');
  assert.equal(tool('ffprobe', win(only('D:\\src\\spritz\\bin\\ffprobe.exe'))), 'D:\\src\\spritz\\bin\\ffprobe.exe');
  assert.equal(tool('ffmpeg', win(only('/usr/bin/ffmpeg', 'D:\\src\\spritz\\bin\\ffmpeg'))), undefined, 'neither a Mac place nor a name without .exe');
});

test('the ffmpeg that ships: the installed Mac app\'s before the checkout\'s; on Windows the checkout\'s', () => {
  const only = (...there) => (p) => there.includes(p);
  const APP = '/Applications/Spritz.app/Contents/Resources/bin/ffmpeg';
  assert.equal(bundled('ffmpeg', { platform: 'darwin', root: '/src/spritz', exists: only(APP, '/src/spritz/bin/ffmpeg') }), APP);
  assert.equal(bundled('ffmpeg', { platform: 'darwin', root: '/src/spritz', exists: only('/src/spritz/bin/ffmpeg', '/opt/homebrew/bin/ffmpeg') }), '/src/spritz/bin/ffmpeg');
  assert.equal(bundled('ffmpeg', { platform: 'darwin', root: '/src/spritz', exists: only('/opt/homebrew/bin/ffmpeg') }), undefined, 'Homebrew\'s is not the one that ships');
  assert.equal(bundled('ffmpeg', { platform: 'win32', root: 'D:\\src\\spritz', exists: only('D:\\src\\spritz\\bin\\ffmpeg.exe') }), 'D:\\src\\spritz\\bin\\ffmpeg.exe');
  assert.equal(bundled('ffmpeg', { platform: 'win32', root: 'D:\\src\\spritz', exists: only(APP) }), undefined);
});

test('on this computer both look where they always did', () => {
  const fs = require('fs');
  if (process.platform === 'win32') return; // the Windows places are pinned above; nothing came before them
  assert.equal(tool('ffmpeg'), ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg'].find((p) => fs.existsSync(p)));
  const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } };
  assert.equal(bundled('ffmpeg'), ['/Applications/Spritz.app/Contents/Resources/bin/ffmpeg', path.join(__dirname, '..', 'bin', 'ffmpeg')].find(isFile));
});
