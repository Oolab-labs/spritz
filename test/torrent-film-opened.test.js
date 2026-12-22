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
