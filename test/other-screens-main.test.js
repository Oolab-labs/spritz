'use strict';
// The main process's half of test/other-screens-opening-and-resume.test.js (2026-12-23). The whole app runs: the window
// over the preload over main.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macApp } = require('./helpers/mac-app');

const MAGNET = 'magnet:?xt=urn:btih:' + 'a'.repeat(40) + '&dn=New';

test('AirPlay taken in the macOS menu while a torrent opens: the film before does not go to the TV', async (t) => {
  const m = await macApp(); t.after(m.end); await m.open(60); await m.pass(2000);
  assert.ok(m.main('castUrl'), 'the open film can go to AirPlay');
  m.run('routeSource(' + JSON.stringify(MAGNET) + ')'); await m.settle();
  await m.airplayOn(); await m.pass(1000);
  assert.deepEqual(m.screens(), ['Mac'], 'it stays on the Mac until the torrent has opened');
  assert.equal(m.main('castEngine'), 'mpv');
});

test('a torrent asked for during a cast leaves that cast alone', async (t) => {
  const m = await macApp(); t.after(m.end); await m.open(60); await m.pass(2000);
  await m.airplayOn(); await m.airplayPlays(65); assert.deepEqual(m.screens(), ['AirPlay']);
  const before = m.main('castUrl');
  m.run('soda.torrent.selectFile(1, null)'); await m.settle();
  assert.equal(m.main('castUrl'), before); assert.deepEqual(m.screens(), ['AirPlay']);
});

test('Google Cast and DLNA start where the window says the film resumes, not where mpv still is', async (t) => {
  const m = await macApp(); t.after(m.end); await m.open(60);
  m.run("soda.cast.load('cast-1', 1200)"); await m.settle(); await m.pass(500);
  assert.deepEqual(m.tv.told, ['load 1200']);
  const d = await macApp(); t.after(d.end); await d.open(60);
  d.run("soda.dlna.load('http://dlna-1/d.xml', 1200)"); await d.settle(); await d.dlnaAnswers(); await d.pass(3000);
  assert.equal(d.main('lastAvTime'), 1200);
});

test('with no place given they start where the film is, as before', async (t) => {
  const m = await macApp(); t.after(m.end); await m.open(60);
  m.run("soda.cast.load('cast-1')"); await m.settle(); await m.pass(500);
  assert.deepEqual(m.tv.told, ['load 60']);
});
