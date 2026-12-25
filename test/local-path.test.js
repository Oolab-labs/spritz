'use strict';
// What counts as a file on this computer. Every "is this local?" in the app used to be startsWith('/'),
// which no Windows path satisfies: there a local film was not served to a TV, had no poster, no credits and
// no place in Continue Watching. Both platforms' rules are pinned here, whichever one the suite runs on.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const shared = require('../src/renderer/local-path');
const main = require('../src/main/local-path');

const NOT_FILES = ['', null, undefined, 42, {}, 'https://example.org/a.mkv', 'http://10.0.0.2:8080/x', 'magnet:?xt=urn:btih:abc',
  'spritz://open', 'Film.mkv', 'folder/Film.mkv', 'file:///Films/a.mkv'];

test('the Mac: a path starts with a slash, and nothing else is one', () => {
  for (const s of ['/Films/a.mkv', '/Volumes/Disk/a b.mkv', '/']) assert.equal(shared.isLocalPath(s, 'darwin'), true, s);
  for (const s of [...NOT_FILES, 'C:\\Films\\a.mkv', 'C:/Films/a.mkv', '\\\\nas\\films\\a.mkv']) assert.equal(shared.isLocalPath(s, 'darwin'), false, String(s));
});

test('with no platform given, the Mac rule (what the page had before the preload said where it runs)', () => {
  assert.equal(shared.isLocalPath('/Films/a.mkv'), true);
  assert.equal(shared.isLocalPath('C:\\Films\\a.mkv'), false);
});

test('Windows: a drive, a share, or a rooted path', () => {
  for (const s of ['C:\\Films\\a.mkv', 'c:/Films/a.mkv', 'D:\\a.mkv', '\\\\nas\\films\\a.mkv', '\\\\10.0.0.9\\share\\x\\a.mkv', '/Films/a.mkv']) {
    assert.equal(shared.isLocalPath(s, 'win32'), true, s);
  }
  // A drive-relative name ("C:a.mkv"), a lone server and a long word before a colon are not files.
  for (const s of [...NOT_FILES, 'C:a.mkv', 'C:', '\\\\nas', '\\\\nas\\', 'cd:\\x', 'ab:/x']) assert.equal(shared.isLocalPath(s, 'win32'), false, String(s));
});

test('the last part of a path: "\\" separates on Windows only', () => {
  assert.equal(shared.baseName('/Films/Show/E01.mkv', 'darwin'), 'E01.mkv');
  assert.equal(shared.baseName('/Films/odd\\name.mkv', 'darwin'), 'odd\\name.mkv', 'a Mac file name may contain a backslash');
  assert.equal(shared.baseName('C:\\Films\\Show\\E01.mkv', 'win32'), 'E01.mkv');
  assert.equal(shared.baseName('C:/Films/Show\\E01.mkv', 'win32'), 'E01.mkv');
  assert.equal(shared.baseName('https://example.org/dir/a.mkv', 'win32'), 'a.mkv');
  assert.equal(shared.baseName('plain', 'win32'), 'plain');
  assert.equal(shared.dirName('C:\\Films\\Show\\E01.mkv', 'win32'), 'C:\\Films\\Show');
  assert.equal(shared.dirName('/Films/Show/E01.mkv', 'darwin'), '/Films/Show');
  assert.equal(shared.dirName('E01.mkv', 'darwin'), '');
});

test('main: a source spelled as a file: URL becomes a path', () => {
  // The Mac: exactly what the callers did before.
  assert.equal(main.sourceFilePath('/Films/a b.mkv', 'darwin'), '/Films/a b.mkv');
  assert.equal(main.sourceFilePath('file:///Films/a%20b.mkv', 'darwin'), '/Films/a b.mkv');
  assert.equal(main.isLocalPath(main.sourceFilePath('https://x/a.mkv', 'darwin'), 'darwin'), false);
  // Windows: the drive is inside the URL's path, a share is its host.
  assert.equal(main.sourceFilePath('C:\\Films\\a b.mkv', 'win32'), 'C:\\Films\\a b.mkv');
  assert.equal(main.sourceFilePath('C:\\Films\\100% Wolf.mkv', 'win32'), 'C:\\Films\\100% Wolf.mkv', 'a plain path is not percent-decoded');
  assert.equal(main.sourceFilePath('file:///C:/Films/a%20b.mkv', 'win32'), 'C:\\Films\\a b.mkv');
  assert.equal(main.sourceFilePath('file://nas/films/a.mkv', 'win32'), '\\\\nas\\films\\a.mkv');
  assert.equal(main.isLocalPath(main.sourceFilePath('https://x/a.mkv', 'win32'), 'win32'), false);
  assert.equal(main.isLocalPath(main.sourceFilePath('file://%ZZ', 'win32'), 'win32'), false, 'a broken URL is not a file');
});

test('main: the disk a file is on', () => {
  assert.equal(main.diskOf('/Users/k/Films/a.mkv', 'darwin'), '/');
  assert.equal(main.diskOf('/Volumes/Big Disk/Films/a.mkv', 'darwin'), '/Volumes/Big Disk');
  assert.equal(main.diskOf('C:\\Films\\a.mkv', 'win32'), 'C:\\');
  assert.equal(main.diskOf('d:/Films/a.mkv', 'win32'), 'd:/');
  assert.equal(main.diskOf('\\\\nas\\films\\Show\\a.mkv', 'win32'), '\\\\nas\\films\\');
  assert.equal(main.diskOf('magnet:?xt=urn:btih:abc', 'win32'), '\\');
});
