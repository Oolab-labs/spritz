'use strict';

// Navigation policy. window.soda is granted to whatever document occupies the window — mpv
// control, torrent add, cast load, local file reads — so letting the renderer navigate anywhere
// hands all of that to the destination. The app never navigates, so the only allowed target is
// the exact document we shipped.

const { test } = require('node:test');
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');
const { isAllowedNavigation, appDocumentUrl } = require('../src/main/nav-guard');

const INDEX = path.join(__dirname, '..', 'src', 'renderer', 'index.html');
const INDEX_URL = pathToFileURL(path.resolve(INDEX)).href;

test('the app document itself is allowed', () => {
  assert.ok(isAllowedNavigation(INDEX_URL, INDEX));
  assert.strictEqual(appDocumentUrl(INDEX), INDEX_URL);
});

test('the same file spelled differently is still allowed', () => {
  // Compared by resolved path, not by string, so an un-normalised spelling of the same document
  // does not get refused and break a legitimate reload.
  const messy = path.join(__dirname, '..', 'src', 'renderer', '..', 'renderer', 'index.html');
  assert.ok(isAllowedNavigation(pathToFileURL(messy).href, INDEX));
});

test('remote and script schemes are refused', () => {
  for (const u of ['https://example.invalid/', 'http://127.0.0.1:8080/',
    'javascript:fetch("//x/"+document.cookie)', 'data:text/html,<script>1</script>',
    'blob:file:///abc', 'about:blank', 'file:']) {
    assert.ok(!isAllowedNavigation(u, INDEX), u + ' must be refused');
  }
});

test('a different local file is refused', () => {
  // The realistic case: something persuades the renderer to load another local HTML file, which
  // would then inherit the whole preload bridge.
  const other = path.join(path.dirname(INDEX), 'evil.html');
  assert.ok(!isAllowedNavigation(pathToFileURL(other).href, INDEX));
  assert.ok(!isAllowedNavigation(pathToFileURL('/tmp/evil.html').href, INDEX));
});

test('traversal back to the app document is not a bypass of anything, but still resolves', () => {
  const viaTraversal = pathToFileURL(path.join(path.dirname(INDEX), 'sub', '..', 'index.html')).href;
  assert.ok(isAllowedNavigation(viaTraversal, INDEX), 'resolves to the same real file');
  const escaped = pathToFileURL(path.join(path.dirname(INDEX), '..', '..', 'package.json')).href;
  assert.ok(!isAllowedNavigation(escaped, INDEX), 'resolving elsewhere is refused');
});

test('query strings and fragments are refused', () => {
  assert.ok(!isAllowedNavigation(INDEX_URL + '?x=1', INDEX));
  assert.ok(!isAllowedNavigation(INDEX_URL + '#x', INDEX));
});

test('malformed input fails closed', () => {
  for (const bad of [null, undefined, '', 42, {}, [], 'not a url', 'file://%ZZ/x']) {
    assert.ok(!isAllowedNavigation(bad, INDEX), JSON.stringify(bad) + ' must be refused');
  }
});

// ---- each computer's rule, on either ----
// Everything above is asked with this computer's own paths, so it checks the rule of whichever computer runs the
// suite and never the other's. The guard takes the platform as a parameter: the two below hand it over, with paths
// as that platform writes them.
const WIN_INDEX = 'C:\\Program Files\\Spritz\\resources\\app.asar\\src\\renderer\\index.html';
const WIN_URL = 'file:///C:/Program%20Files/Spritz/resources/app.asar/src/renderer/index.html';
const win = (target, index = WIN_INDEX) => isAllowedNavigation(target, index, 'win32');

test('Windows: the app document is allowed, by whichever spelling of its drive and folders', () => {
  assert.ok(win(WIN_URL));
  assert.ok(win(WIN_URL.replace('/C:/Program%20Files/', '/c:/PROGRAM%20FILES/')), 'Windows names a file in any case');
  assert.ok(win('file:///C:/Program%20Files/Spritz/resources/../resources/app.asar/src/renderer/index.html'), 'the same file, the long way round');
  assert.ok(win('file://nas/apps/Spritz/index.html', '\\\\nas\\apps\\Spritz\\index.html'), 'on a share, the server is the address\'s host');
});

test('Windows: every other document is refused', () => {
  for (const u of [
    WIN_URL.replace('index.html', 'evil.html'), 'file:///C:/Users/me/Downloads/index.html', 'file:///D:/Program%20Files/Spritz/resources/app.asar/src/renderer/index.html',
    'file://nas/Program%20Files/Spritz/resources/app.asar/src/renderer/index.html', // the same path on some server
    WIN_URL + '?x=1', WIN_URL + '#x', 'https://example.invalid/', 'data:text/html,<script>1</script>',
    'file:///Program%20Files/Spritz/resources/app.asar/src/renderer/index.html', // no drive: not a place on Windows
    'file:///C:/Program%20Files/Spritz/%ZZ', null, '', 42
  ]) assert.ok(!win(u), String(u) + ' must be refused');
  assert.ok(!win('file://other/apps/Spritz/index.html', '\\\\nas\\apps\\Spritz\\index.html'), 'another server\'s copy');
});

test('the Mac: its rule is the same on any computer, and a Windows address means nothing to it', () => {
  const MAC_INDEX = '/Applications/Spritz.app/Contents/Resources/app.asar/src/renderer/index.html';
  const mac = (target) => isAllowedNavigation(target, MAC_INDEX, 'darwin');
  assert.ok(mac('file://' + MAC_INDEX));
  assert.ok(mac('file:///Applications/Spritz.app/Contents/Resources/app.asar/src/renderer/%69ndex.html'), 'percent-encoded, the same file');
  assert.ok(mac('file:///Applications/Spritz.app/Contents/Resources/../Resources/app.asar/src/renderer/index.html'));
  for (const u of ['file:///Applications/Spritz.app/Contents/Resources/app.asar/src/renderer/evil.html', 'file:///applications/spritz.app/Contents/Resources/app.asar/src/renderer/index.html',
    'file://' + MAC_INDEX + '#x', WIN_URL, 'file:///etc/passwd']) assert.ok(!mac(u), u + ' must be refused');
});
