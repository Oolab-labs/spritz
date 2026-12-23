'use strict';
// Closing a torrent threw away everything it had fetched, and opening it again started from nothing. On 2026-12-22, with one
// or two people sharing it, one episode's first pieces were fetched five times in nine minutes: every retry, and every
// Resume, waited for the swarm again. The pieces of the last torrent closed now stay until another one is opened or
// Spritz quits.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { swarm, until, wait, stored } = require('./helpers/swarm');
const MB = 1048576;

async function read(url, from, to) {
  const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 20000);
  try { return Buffer.from(await (await fetch(url, { headers: { range: `bytes=${from}-${to}` }, signal: abort.signal })).arrayBuffer()); } finally { clearTimeout(timer); }
}
async function watched(mac, src, done = (t) => stored(t)) {
  const ready = mac.next('torrent:ready'); mac.torrent.add(src); await ready;
  await until('the download', () => done(mac.live()));
}
const have = (t) => t.bitfield.buffer.reduce((n, b) => n + b.toString(2).replace(/0/g, '').length, 0);

test('a film opened again starts from what was already here, with nobody sharing it any more', async (t) => {
  const { friend, spritz } = await swarm(t), a = await friend({ 'Film.mkv': 12 }), mac = spritz();
  await watched(mac, a.magnet);
  mac.torrent.cancel(); await a.leave();
  const ready = mac.next('torrent:ready', 4000); mac.torrent.add(a.magnet);
  const { url } = await ready;
  assert.equal(mac.live().numPeers, 0);
  const film = a.bytes('Film.mkv');
  assert.ok((await read(url, 0, 999)).equals(film.subarray(0, 1000)), 'the start');
  assert.ok((await read(url, 11 * MB, 11 * MB + 999)).equals(film.subarray(11 * MB, 11 * MB + 1000)), 'the end');
  assert.equal(mac.events.filter((e) => e.type === 'torrent:error').length, 0);
});

test('half a film opened again fetches only the other half, even straight after closing', async (t) => {
  const { friend, spritz } = await swarm(t), a = await friend({ 'Film.mkv': 24 }, { limit: 6 * MB }), mac = spritz();
  await watched(mac, a.magnet, (x) => have(x) >= 12);
  const had = have(mac.live());
  const ready = mac.next('torrent:ready'); mac.torrent.cancel(); mac.torrent.add(a.magnet); const { url } = await ready;
  assert.ok(have(mac.live()) >= had, `${have(mac.live())} pieces here, ${had} before closing`);
  await until('the rest', () => stored(mac.live()));
  // A piece half way through when it closed is fetched again; whole ones are not.
  assert.ok(mac.live().received <= (25 - had) * MB + MB / 2, `fetched ${(mac.live().received / MB).toFixed(1)} MB for ${25 - had} missing pieces`);
  const film = a.bytes('Film.mkv');
  assert.ok((await read(url, 0, film.length - 1)).equals(film), 'every byte is right');
});

test('an episode opened again from its season keeps its pieces, and the season stays pickable', async (t) => {
  const { friend, spritz } = await swarm(t), a = await friend({ 'S01E01.mkv': 11, 'S01E02.mkv': 11 }, { name: 'Season' }), mac = spritz();
  let listed = mac.next('torrent:metadata'); mac.torrent.add(a.magnet); await listed;
  let ready = mac.next('torrent:ready'); mac.torrent.selectFile(1); await ready;
  await until('episode 2', () => { const t = mac.live(), f = t.files[1]; return stored(t, f._startPiece, f._endPiece); });
  mac.torrent.cancel(); await a.leave();
  listed = mac.next('torrent:metadata', 4000); mac.torrent.add(a.magnet);
  assert.deepEqual((await listed).files.map((f) => f.name), ['S01E01.mkv', 'S01E02.mkv']);
  ready = mac.next('torrent:ready', 4000); mac.torrent.selectFile(1);
  assert.ok((await read((await ready).url, 0, 999)).equals(a.bytes('S01E02.mkv').subarray(0, 1000)));
});

test('opening another torrent removes the pieces of the last one; quitting removes them all', async (t) => {
  const { friend, spritz } = await swarm(t), a = await friend({ 'A.mkv': 11 }, { name: 'One' }), b = await friend({ 'B.mkv': 11 }, { name: 'Two' }), mac = spritz();
  await watched(mac, a.magnet); const [first] = mac.folders();
  mac.torrent.cancel(); await wait(200);
  assert.deepEqual(mac.folders(), [first], 'kept while nothing else is opened');
  await watched(mac, b.magnet);
  await until('the first film to go', () => !mac.folders().includes(first));
  assert.equal(mac.folders().length, 1);
  mac.torrent.cancel(); mac.torrent.teardown();
  await until('everything to go', () => mac.folders().length === 0);
  assert.equal(fs.readdirSync(path.join(mac.home, 'spritz/torrents/owned-v1')).length, 0);
});

test('a file that went missing while the film was closed is fetched again, not played as zeros', async (t) => {
  const { friend, spritz } = await swarm(t), a = await friend({ 'Film.mkv': 11 }), mac = spritz();
  await watched(mac, a.magnet); const file = path.join(mac.live().path, 'Film.mkv');
  mac.torrent.cancel(); await wait(200); fs.rmSync(file);
  await watched(mac, a.magnet);
  assert.ok(fs.readFileSync(path.join(mac.live().path, 'Film.mkv')).equals(a.bytes('Film.mkv')));
});
