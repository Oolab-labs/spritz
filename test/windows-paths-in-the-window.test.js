'use strict';
// The window on Windows. It has no `process`: the preload tells it which computer it is on (soda.platform), and from
// that it knows what a file of this computer looks like (src/renderer/local-path.js). Told 'darwin' it reads a path as
// a Mac does, where "C:\Films\a.mkv" is no path at all; that is how every other test of the window runs.
// Here the whole window runs (helpers/mac-window.js) told it is on Windows, on whichever computer runs the suite.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macWindow } = require('./helpers/mac-window');

const FILM = 'C:\\Films\\Show\\Show.S01E01.mkv';
const RECENT = [{ src: FILM, title: 'Episode 1', pos: 60, dur: 600 }, { src: '\\\\nas\\films\\Other.mkv', title: 'On a share', pos: 60, dur: 600 },
  { src: 'https://example.org/film.mp4', title: 'From the web', pos: 60, dur: 600 }];
async function windows(answers) { const m = macWindow({ platform: 'win32', 'history.recents': () => [], ...answers }); await m.settle(); return m; }

test('a film is named by the last part of its path, as it is written', async () => {
  const m = await windows(), title = (s) => m.run('titleFromSrc(' + JSON.stringify(s) + ')');
  assert.equal(title('C:\\Films\\Some Film (2019).mkv'), 'Some Film (2019)');
  assert.equal(title('C:/Films/Some Film (2019).mkv'), 'Some Film (2019)', 'Windows takes either slash');
  assert.equal(title('\\\\nas\\films\\Show\\Show.S01E02.mkv'), 'Show.S01E02');
  assert.equal(title('C:\\Films\\100% Wolf.mkv'), '100% Wolf', 'a file\'s name is not percent-encoded: "% W" is not an escape gone wrong');
  assert.equal(title('https://example.org/films/a%20b.mkv'), 'a b', 'an address is still read as an address');
  assert.equal(title('magnet:?xt=urn:btih:abc&dn=Some+Film'), 'Some Film');
});

test('opened, it is a file of this computer: mpv gets the path as it is, and its folder is the show', async () => {
  const m = await windows();
  m.run('routeSource(' + JSON.stringify(FILM) + ')'); await m.settle();
  assert.deepEqual(m.calls('player.load').map(([src]) => src), [FILM]);
  assert.equal(m.run('currentLocalPath'), FILM);
  assert.equal(m.run('showKeyOf()'), 'C:\\Films\\Show', 'what the audio and subtitle languages are remembered for');
});

test('Continue Watching asks for a picture of a film on this computer, and of nothing else', async () => {
  const m = await windows({ 'history.recents': () => RECENT, thumbAt: () => null });
  await m.settle();
  assert.deepEqual(m.calls('thumbAt').map(([src]) => src), [FILM, '\\\\nas\\films\\Other.mkv']);
});

test('the same on a Mac: a Windows path is not a file there, and is not opened or pictured as one', async () => {
  const m = macWindow({ 'history.recents': () => RECENT, thumbAt: () => null }); await m.settle();
  assert.deepEqual(m.calls('thumbAt'), []);
  m.run('routeSource(' + JSON.stringify(FILM) + ')'); await m.settle();
  assert.equal(m.run('currentLocalPath'), null);
});
