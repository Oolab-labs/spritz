'use strict';
// A film that is a file on this computer, sent to each kind of TV. Whether a source is a file here is read from how its
// path looks, and a Windows path ("C:\Films\Film.mkv") looks nothing like a Mac's. Until the Windows port every such
// check was "does it start with a slash": on Windows a film on the disk was taken for an address, and no TV would have
// been given a stream of it. Every other test of the whole app plays '/Film.mkv', which both computers take for a file.
// Here the film is a real file, named as the computer the suite runs on names it, and the app is that computer's: the
// Mac's on a Mac (and on Linux, where the suite is also run), the Windows app on Windows, which has no AirPlay.
// The whole app runs (helpers/mac-app.js). The test is mpv, the TVs, and the server that makes their streams.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { macApp } = require('./helpers/mac-app');

const WINDOWS = process.platform === 'win32';
// The film, playing here at 1:00.
async function playing(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'films-')), file = path.join(dir, name); fs.writeFileSync(file, '');
  const m = await macApp({ file, platform: WINDOWS ? 'win32' : 'darwin' }); t.after(() => { m.end(); fs.rmSync(dir, { recursive: true, force: true }); });
  await m.open(60);
  return Object.assign(m, { file });
}
// What the server the TVs share was asked to make that kind of stream from.
const madeFrom = (m, how) => m.made.filter(([h]) => h === how).map(([, from]) => from);

test('it plays here as a file: mpv is handed its path, and the window names it without its folder', async (t) => {
  const m = await playing(t, 'Some Film (2019).mkv');
  assert.equal(m.film.file, m.file);
  assert.equal(m.run('currentLocalPath'), m.file, 'the window takes it for a file of this computer');
  assert.equal(m.run('currentTitle'), 'Some Film (2019)');
  assert.deepEqual(m.screens(), ['Mac']);
});

test('Google Cast: the stream the TV plays is made from the file', async (t) => {
  const m = await playing(t, 'Film.mkv'); await m.device('Cast TV'); await m.castAnswers(); await m.castPlays(65);
  assert.deepEqual(madeFrom(m, 'serveMkv'), [m.file]);
  assert.deepEqual([m.screens(), m.tv.url], [['Google Cast'], 'http://mac/mkv/film']);
});

test('DLNA: the TV is given the file itself', async (t) => {
  const m = await playing(t, 'Film.mkv'); await m.device('Dlna TV'); await m.dlnaAnswers(); await m.dlnaPlays(65);
  assert.deepEqual(madeFrom(m, 'serve'), [m.file]);
  assert.deepEqual([m.screens(), m.dl.url], [['DLNA'], 'http://mac/file/film.mkv']);
});

test('a Spritz TV: its stream is made from the file', async (t) => {
  const m = await playing(t, 'Film.mkv'); await m.spritz('Den'); await m.ready(); await m.plays('den', 65);
  assert.deepEqual(m.streams.map((s) => s.asked.file), [m.file]);
  assert.deepEqual(m.screens(), ['Den']);
});

test('AirPlay: what it plays is made from the file', { skip: WINDOWS && 'AirPlay is the Mac\'s own: the Windows app has no such way to a TV' }, async (t) => {
  const m = await playing(t, 'Film.mp4'); await m.airplayOn(); await m.airplayPlays(65);
  assert.deepEqual(madeFrom(m, 'prepareCast'), [m.file]);
  assert.deepEqual([m.screens(), m.air.item], [['AirPlay'], 'http://mac/file/film.mp4']);
});

test('from one TV to the next, each is given the same file', async (t) => {
  const m = await playing(t, 'Film.mkv');
  await m.spritz('Den'); await m.ready(); await m.plays('den', 500);
  await m.device('Cast TV'); await m.castAnswers(); await m.castPlays(505);
  assert.deepEqual([m.screens(), madeFrom(m, 'serveMkv')], [['Google Cast'], [m.file]]);
  await m.device('Dlna TV'); await m.dlnaAnswers(); await m.dlnaPlays(510);
  assert.deepEqual([m.screens(), madeFrom(m, 'serve')], [['DLNA'], [m.file]]);
});
