'use strict';
// What Spritz has to say must be readable. Every message was written into the torrent pill, which is inside the player:
// on the home screen it was never drawn, during a torrent the next progress report (one a second) wrote over it, and
// it faded with the control bar. Messages have an element of their own now. The window runs as shipped (helpers/).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macWindow } = require('./helpers/mac-window');
const { macApp } = require('./helpers/mac-app');

const said = (m) => (m.el('toast') || { textContent: '' }).textContent;
const isIn = (el, id) => { for (let e = el; e; e = e.parentNode) if (e.id === id) return true; return false; };
const pill = (m) => m.el('torrent-status');
const say = (m, text, ms, kind) => m.run('toast(' + [text, ms, kind].map((a) => JSON.stringify(a)).join(',') + ')');
const PROGRESS = { peers: 4, speed: 400000, progress: 0.3, downloaded: 3e8, length: 1e9, buffered: [] };
const MAGNET = 'magnet:?xt=urn:btih:' + 'a'.repeat(40);

test('a message is not inside the player, so the home screen can show it', async () => {
  const m = macWindow(); await m.settle();
  assert.ok(m.el('player').classList.contains('hidden'));
  say(m, 'Paired', 2000, 'success');
  assert.equal(said(m), 'Paired');
  for (const box of ['player', 'home']) assert.equal(isIn(m.el('toast'), box), false, 'inside #' + box);
});

test('a torrent refused by the VPN rule says so on the home screen', async () => {
  const m = macWindow({ vpnStatus: { active: false } }); await m.settle();
  m.run('settings.requireVpn = true; routeSource(' + JSON.stringify(MAGNET) + ')'); await m.settle();
  assert.equal(m.el('home').classList.contains('hidden'), false);
  assert.match(said(m), /^Torrent blocked/);
});

test('progress reports leave a message alone, and a message leaves the pill alone', async () => {
  const m = macWindow(); await m.settle();
  m.run('routeSource(' + JSON.stringify(MAGNET) + ')'); await m.settle();
  await m.emit('torrent.onProgress', PROGRESS);
  const status = pill(m).textContent; assert.ok(status);
  say(m, 'Living Room TV didn’t answer', 7000, 'warning');
  assert.equal(pill(m).textContent, status, 'the pill still says how the download is doing');
  for (let i = 0; i < 6; i++) { await m.tick(1000); await m.emit('torrent.onProgress', i % 2 ? { ...PROGRESS, complete: true, progress: 1 } : PROGRESS); }
  assert.equal(said(m), 'Living Room TV didn’t answer', 'still up after six reports');
  await m.tick(1100);
  assert.equal(said(m), '', 'and gone when its time is up');
});

test('a new message replaces the last one and gets its own full time', async () => {
  const m = macWindow(); await m.settle();
  say(m, 'first', 2000); await m.tick(1900); say(m, 'second', 2000); await m.tick(1900);
  assert.equal(said(m), 'second'); await m.tick(200); assert.equal(said(m), '');
});

test('a message goes when its time is up, whatever was opened meanwhile', async () => {
  const m = macWindow(); await m.settle();
  say(m, 'Subtitles added', 1000); m.run('routeSource("/Other.mkv")'); await m.settle(); await m.tick(1100);
  assert.equal(said(m), '');
});

test('a long message is up long enough to read, but not for ever', async () => {
  const m = macWindow(); await m.settle();
  say(m, 'x'.repeat(100), 2600); await m.tick(5900); assert.notEqual(said(m), '', '100 letters: 6 s');
  await m.tick(200); assert.equal(said(m), '');
  say(m, 'x'.repeat(5000), 2600); await m.tick(9900); assert.notEqual(said(m), '');
  await m.tick(200); assert.equal(said(m), '', '10 s at most');
});

test('a link that will not open says why, on the home screen too', async () => {
  const m = macWindow(); await m.settle();
  m.run('routeSource("https://example.com/film.mp4")'); await m.settle();
  m.run("controls.classList.add('idle'); torrentStatus.classList.add('controls-hidden')"); // the bar had faded
  await m.emit('player.onNotice', { message: 'Could not load stream: no media' });
  assert.equal(said(m), 'Could not load stream: no media');
  await m.tick(3000);
  assert.equal(m.el('home').classList.contains('hidden'), false, 'it went home');
  assert.equal(said(m), 'Could not load stream: no media', 'and still says why');
});

test('opening Spritz says nothing', async (t) => {
  const m = await macApp(); t.after(m.end); await m.pass(3000);
  assert.deepEqual([said(m), pill(m).textContent], ['', '']);
});

test('upscaling says what it did when it was picked from the menu or the keyboard, not when Settings shows it', async (t) => {
  const m = await macApp(); t.after(m.end); await m.pass(3000);
  m.run("setAnime4k('A')"); await m.settle();
  assert.equal(said(m), '', 'Settings: its own switch shows it');
  await m.emit('menu.onAction', 'shader-B'); await m.settle();
  assert.equal(said(m), 'Anime4K · Mode B');
  await m.open(10); await m.key(48, '0', { ctrlKey: true }); await m.settle();
  assert.equal(said(m), 'Upscaling off');
});
