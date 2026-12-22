'use strict';
// "No seeders" closes the film, so the torrent engine must know when the player has it open. The whole app runs here:
// the window asks for the film, main hands it to mpv, and mpv says when it is open.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macApp } = require('./helpers/mac-app');
const FILM = 'http://localhost:4000/webtorrent/' + 'a'.repeat(40) + '/Film.mkv';

test('the torrent engine hears which film has opened, on the Mac and on its way to a TV', async () => {
  const opened = [], m = await macApp({ file: FILM, torrent: { opened: (url) => opened.push(url) } });
  await m.open(60); assert.deepEqual(opened, [FILM]);
  await m.spritz('Den'); await m.ready(); await m.open(60); assert.deepEqual(opened, [FILM, FILM]);
});

test('and hears nothing while the player is still waiting for it', async () => {
  const opened = [], m = await macApp({ file: FILM, torrent: { opened: (url) => opened.push(url) } });
  m.hold('mpv'); await m.open(60); assert.deepEqual(opened, []);
});

// The next film goes to the same TV as soon as it can, and going there stops the Mac's player: for an MP4 that is at once,
// before the player has it open.
const ONE = FILM.replace('Film.mkv', 'E1.mp4'), TWO = FILM.replace('Film.mkv', 'E2.mp4');
const TVS = {
  'a DLNA TV': [async (m) => { await m.device('Dlna TV'); await m.dlnaAnswers(); }, (m, no) => m.dlnaAnswers(no)],
  'a Google Cast TV': [async (m) => { await m.device('Cast TV'); await m.castAnswers(); }, (m, no) => m.castAnswers(no)],
  // The TV macOS still has selected takes the next film by itself, and its clock is what says so.
  'an AirPlay TV': [(m) => m.airplayOn(), async (m, no) => { m.air.broken = !!no; await m.pass(3000); }]
};
async function nextOn(t, tv) {
  const opened = [], m = await macApp({ file: ONE, torrent: { opened: (url) => opened.push(url) } }); t.after(m.end);
  await m.open(60); await TVS[tv][0](m); assert.notEqual(m.run('engine'), 'mpv', 'the first one is on the TV');
  opened.length = 0; m.hold('mpv'); m.air.broken = true; // no clock yet
  m.run("leaveCastForNext(); routeSource('" + TWO + "', false, { autoNext: true })"); await m.settle(); await m.pass(500);
  assert.deepEqual(opened, [], 'nobody has it open yet');
  return { m, opened };
}
for (const tv of Object.keys(TVS)) {
  test('the next film is open once ' + tv + ' has it, though the Mac never opened it', async (t) => {
    const { m, opened } = await nextOn(t, tv); await TVS[tv][1](m); await m.settle();
    assert.ok(opened.length, 'the engine was not told'); assert.ok(opened.every((url) => url === TWO), String(opened));
  });
  test('and not when ' + tv + ' refuses it', async (t) => {
    const { m, opened } = await nextOn(t, tv); await TVS[tv][1](m, new Error('no')); await m.settle();
    assert.deepEqual(opened, []);
  });
}
