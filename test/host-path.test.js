'use strict';
// What the tests themselves use to name a file or a disk the way the computer they run on does
// (test/helpers/host-path.js). Its Windows half would otherwise only ever run on a Windows machine, so each is
// checked here for both computers, whichever one runs the suite.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { native, onDisk } = require('./helpers/host-path');
const { diskOf, isLocalPath } = require('../src/main/local-path');

test('native(): a literal, as that computer\'s path.join hands it back', () => {
  assert.equal(native('/tmp/test/subs/v1.vtt', '/'), '/tmp/test/subs/v1.vtt');
  assert.equal(native('/tmp/test/subs/v1.vtt', '/'), path.posix.join('/tmp/test', 'subs', 'v1.vtt'));
  assert.equal(native('/tmp/test/subs/v1.vtt', '\\'), '\\tmp\\test\\subs\\v1.vtt');
  assert.equal(native('/tmp/test/subs/v1.vtt', '\\'), path.win32.join('/tmp/test', 'subs', 'v1.vtt'));
  assert.equal(native('native/airplay/airplay_addon.mm', '\\'), path.win32.relative('C:\\spritz', 'C:\\spritz\\native\\airplay\\airplay_addon.mm'));
  assert.equal(native('/tmp/vod/3.ts'), path.join('/tmp/vod', '3.ts'), 'with nothing said, this computer');
});

test('onDisk(): films the app takes for files of this computer, on disks it tells apart', () => {
  for (const platform of ['darwin', 'win32']) {
    const p = platform === 'win32' ? path.win32 : path.posix;
    const one = onDisk('NAS', 'a.mkv', platform), two = onDisk('NAS', 'b.mkv', platform), usb = onDisk('USB', 'd.mkv', platform), own = onDisk(null, 'c.mkv', platform);
    for (const film of [one, two, usb, own]) assert.equal(isLocalPath(film, platform), true, film);
    assert.equal(diskOf(one, platform), diskOf(two, platform), 'two films of one disk: ' + platform);
    assert.equal(new Set([one, usb, own].map((film) => diskOf(film, platform))).size, 3, 'three disks: ' + platform);
    assert.ok(one.startsWith(onDisk('NAS', '', platform)), 'a disk with no film named is the start of its films\' paths');
    assert.equal(p.basename(one, '.mkv'), 'a');
  }
  // The Mac's are the very strings the tests had before there was a Windows.
  assert.deepEqual([onDisk('NAS', 'a.mkv', 'darwin'), onDisk('USB', 'd.mkv', 'darwin'), onDisk(null, 'c.mkv', 'darwin')], ['/Volumes/NAS/a.mkv', '/Volumes/USB/d.mkv', '/films/c.mkv']);
  assert.deepEqual([onDisk('NAS', 'a.mkv', 'win32'), onDisk('USB', 'd.mkv', 'win32'), onDisk(null, 'c.mkv', 'win32')], ['N:\\a.mkv', 'U:\\d.mkv', 'C:\\films\\c.mkv']);
  assert.equal(onDisk('NAS', 'a.mkv', 'linux'), '/Volumes/NAS/a.mkv', 'anything that is not Windows is named as the Mac names it');
});
