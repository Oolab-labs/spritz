'use strict';
// The Spritz TV is picked in the cast menu while a film is still opening. Measured on the LG 2026-12-23, 2 of 2: a torrent
// was opened, the TV was picked a second later, and the TV played the film that had been open before, under the new
// title on the Mac. The main process sends the film mpv has, and mpv gets a torrent's address only once it has one.
// The whole window runs; the test is mpv, the torrent engine, the TV and the viewer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macWindow } = require('./helpers/mac-window');

const TVS = [{ id: 'lg', name: 'LG', status: 'online' }, { id: 'den', name: 'Den', status: 'online' }];
const MAGNET = 'magnet:?xt=urn:btih:abc&dn=Slow';
async function mac(over) {
  const m = macWindow(Object.assign({ 'history.recents': () => [], 'receiver.list': () => TVS, 'receiver.pending': () => [],
    'receiver.command': () => ({ ok: true }), 'receiver.play': () => ({ ok: true, mediaId: 'm1' }) }, over));
  await m.settle(); await m.emit('receiver.onEvent', { type: 'targets', targets: TVS });
  return m;
}
const mpv = (m, name, value) => m.emit('player.onEvent', { type: 'property-change', name, value });
async function loaded(m) {
  await m.settle(); await m.emit('player.onEvent', { type: 'file-loaded' });
  for (const [name, value] of [['duration', 3000], ['time-pos', 0], ['pause', false]]) await mpv(m, name, value);
}
async function open(m, src) { m.run('routeSource(' + JSON.stringify(src) + ')'); await m.settle(); }
const files = (m, n) => m.emit('torrent.onMetadata', { files: Array.from({ length: n }, (_, i) => ({ index: i, name: 'Slow.S01E0' + (i + 1) + '.mkv', length: 1e9, playable: true })) });
const pick = (m, name) => m.click(m.el('receiver-list').children.find((li) => li.textContent.includes(name)));
const sent = (m) => m.calls('receiver.play').map(([id]) => id);
const message = (m) => m.el('toast').classList.contains('hidden') ? '' : m.el('toast').textContent;

test('a torrent still looking for its film: the TV gets that film once it has opened, not the one before', async () => {
  const m = await mac(); await open(m, '/Before.mkv'); await loaded(m);
  await open(m, MAGNET); m.forget();
  await pick(m, 'LG');
  assert.deepEqual(sent(m), [], 'nothing goes to the TV yet: mpv still has the film before');
  await files(m, 1); await m.emit('torrent.onReady', { url: 'http://127.0.0.1:1/0' });
  assert.deepEqual(sent(m), []);
  await loaded(m);
  assert.deepEqual(sent(m), ['lg'], 'and once, when it is open');
  assert.equal(m.run('engine'), 'receiver');
});

test('the same when the film before was closed first', async () => {
  const m = await mac(); await open(m, '/Before.mkv'); await loaded(m); m.run('stop()'); await m.settle();
  await open(m, MAGNET); m.forget(); await pick(m, 'LG');
  assert.deepEqual(sent(m), []);
  await files(m, 1); await m.emit('torrent.onReady', { url: 'http://127.0.0.1:1/0' }); await loaded(m);
  assert.deepEqual(sent(m), ['lg']);
});

test('a season pack waiting for a file to be chosen: the TV gets the one that is chosen', async () => {
  const m = await mac(); await open(m, '/Before.mkv'); await loaded(m); await open(m, MAGNET); await files(m, 3); m.forget();
  await pick(m, 'LG'); assert.deepEqual(sent(m), []);
  m.run('selectTorrentFile(1)'); await m.emit('torrent.onReady', { url: 'http://127.0.0.1:1/1' }); await loaded(m);
  assert.deepEqual(sent(m), ['lg']); assert.match(m.run('currentKey'), /spritz-file=1$/);
});

test('another episode of the pack being opened: not the one that is still in mpv', async () => {
  const m = await mac(); await open(m, MAGNET); await files(m, 3); m.run('selectTorrentFile(0)');
  await m.emit('torrent.onReady', { url: 'http://127.0.0.1:1/0' }); await loaded(m);
  m.run('selectTorrentFile(1)'); await m.settle(); m.forget(); await pick(m, 'LG');
  assert.deepEqual(sent(m), []);
  await m.emit('torrent.onReady', { url: 'http://127.0.0.1:1/1' }); await loaded(m);
  assert.deepEqual(sent(m), ['lg']);
});

test('a site link that is still being looked up', async () => {
  const m = await mac(); await open(m, '/Before.mkv'); await loaded(m); await open(m, 'https://www.youtube.com/watch?v=abcdefghijk'); m.forget();
  await pick(m, 'LG'); assert.deepEqual(sent(m), []);
  await loaded(m); assert.deepEqual(sent(m), ['lg']);
});

test('the viewer is told that it is coming', async () => {
  const m = await mac(); await open(m, MAGNET); await pick(m, 'LG');
  assert.equal(message(m), 'It will play on LG as soon as it has opened');
});

test('a film that is open goes at once', async () => {
  const m = await mac(); await open(m, '/Film.mkv'); await loaded(m); m.forget();
  await pick(m, 'LG'); assert.deepEqual(sent(m), ['lg']); assert.equal(message(m), '');
});

test('two TVs picked while it opens: the last one gets it', async () => {
  const m = await mac(); await open(m, MAGNET); m.forget(); await pick(m, 'LG'); await pick(m, 'Den');
  await files(m, 1); await m.emit('torrent.onReady', { url: 'http://127.0.0.1:1/0' }); await loaded(m);
  assert.deepEqual(sent(m), ['den']);
});

test('stopped, or another film opened, before it was ready: nothing goes to the TV', async () => {
  for (const instead of ['stop()', "routeSource('/Other.mkv')"]) {
    const m = await mac(); await open(m, MAGNET); await pick(m, 'LG'); m.forget();
    m.run(instead); await m.settle(); if (/route/.test(instead)) await loaded(m);
    assert.deepEqual(sent(m), [], instead);
    await open(m, '/Later.mkv'); await loaded(m); assert.deepEqual(sent(m), [], instead + ', then a later film');
  }
});

// ---- found by review, 2026-12-23
test('the film before runs out while the new one opens: that is not the new film\'s end, and the pick still waits', async () => {
  const m = await mac(); await open(m, '/Before.mkv'); await loaded(m); await open(m, MAGNET); m.forget();
  await m.emit('player.onEvent', { type: 'end-file', reason: 0 });
  assert.deepEqual(m.calls('history.remove'), [], 'the new film keeps its saved place');
  await pick(m, 'LG'); assert.deepEqual(sent(m), []);
  await files(m, 1); await m.emit('torrent.onReady', { url: 'http://127.0.0.1:1/0' }); await loaded(m);
  assert.deepEqual(sent(m), ['lg']);
});

// The film that failed to open is the one mpv was last given, so the main process sends the right one.
const fails = async (m) => { await m.emit('player.onEvent', { type: 'end-file', reason: 2 }); await m.emit('player.onEvent', { type: 'end-file', reason: 4 }); };
test('a film that fails to open leaves no TV waiting: the next one opened is not sent there', async () => {
  const m = await mac(); await open(m, '/Before.mkv'); await loaded(m); await open(m, '/Broken.mkv'); await pick(m, 'LG'); m.forget();
  await fails(m);
  m.run("routeSource('/Later.mkv', false, { autoNext: true })"); await loaded(m); // as Next, a queue or a folder goes on
  assert.deepEqual(sent(m), []);
});

test('once the open has failed, a pick goes to the main process at once, as before', async () => {
  const m = await mac(); await open(m, '/Before.mkv'); await loaded(m); await open(m, '/Broken.mkv'); await fails(m); m.forget();
  await pick(m, 'LG'); assert.deepEqual(sent(m), ['lg']); assert.equal(message(m), '');
});

test('the message goes when the film does, or when it is stopped', async () => {
  const m = await mac(); await open(m, '/Slow.mkv'); await pick(m, 'LG'); assert.notEqual(message(m), '');
  await loaded(m); assert.equal(message(m), '', 'it is on its way to the TV now');
  const n = await mac(); await open(n, MAGNET); await pick(n, 'LG'); n.run('stop()'); await n.settle();
  assert.equal(message(n), '');
});

