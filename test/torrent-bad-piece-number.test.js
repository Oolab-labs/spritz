'use strict';
// Anyone sharing a torrent can say "I have piece 399,999,999" of a film with 21 pieces. WebTorrent believed it: its count of
// who has what became that long, and filling it in used up all the memory and closed Spritz, the film on the TV with it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { swarm, until, wait } = require('./helpers/swarm');
const ABSURD = 399999999;

// Someone real who joins with nothing and says whatever `says` does with the connection to Spritz.
async function stranger(t, client, source, says) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-stranger-')), c = client(), s = { said: 0, closed: 0 };
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const torrent = c.add(source, { path: dir, deselect: true });
  torrent.on('wire', (wire) => { wire.once('close', () => { s.closed++; }); setTimeout(() => { if (!wire.destroyed) { says(wire); s.said++; } }, 200); });
  await until('the stranger to listen', () => c.torrentPort);
  s.address = '127.0.0.1:' + c.torrentPort;
  return s;
}
const counted = (torrent) => torrent._rarityMap._pieces.length; // WebTorrent's count of who has what: one number for each piece

test('a piece number no film has does not grow the list of pieces, and the film still arrives', async (t) => {
  const { friend, spritz, client } = await swarm(t), a = await friend({ 'Film.mkv': 20 }, { limit: 4 * 1048576 }), mac = spritz();
  const liar = await stranger(t, client, a.torrent.torrentFile, (wire) => wire.have(ABSURD));
  const ready = mac.next('torrent:ready'); mac.torrent.add(a.magnet); await ready;
  mac.live().addPeer(liar.address);
  await until('the stranger to have spoken', () => liar.said);
  await wait(300);
  assert.equal(counted(mac.live()), mac.live().pieces.length); // before anyone else joins or leaves: that is what ran out of memory
  await until('the stranger to be sent away', () => liar.closed);
  await until('the whole film', () => mac.live().progress === 1);
  assert.ok(fs.readFileSync(path.join(mac.live().path, 'Film.mkv')).equals(a.bytes('Film.mkv')));
  assert.equal(mac.events.filter((e) => e.type === 'torrent:error').length, 0);
});

test('one past the last piece is refused; the last piece is not', async (t) => {
  const { friend, spritz, client } = await swarm(t), a = await friend({ 'Film.mkv': 20 }, { limit: 1048576 }), mac = spritz();
  const honest = await stranger(t, client, a.torrent.torrentFile, (wire) => wire.have(20)), wrong = await stranger(t, client, a.torrent.torrentFile, (wire) => wire.have(21));
  const ready = mac.next('torrent:ready'); mac.torrent.add(a.magnet); await ready;
  assert.equal(mac.live().pieces.length, 21);
  mac.live().addPeer(honest.address); mac.live().addPeer(wrong.address);
  await until('both to have spoken', () => honest.said && wrong.said);
  await until('the wrong one to be sent away', () => wrong.closed);
  await wait(300);
  assert.equal(honest.closed, 0, 'the one with the last piece stays');
  assert.ok(mac.live().wires.some((w) => w.peerPieces.get(20) && !w.peerPieces.get(0)), 'and is known to have it');
  assert.equal(counted(mac.live()), 21);
});

test('said before the file list is here, when nobody knows how many pieces there are, it does no harm either', async (t) => {
  const { friend, spritz, client } = await swarm(t), a = await friend({ 'Film.mkv': 11 }), mac = spritz(), bare = 'magnet:?xt=urn:btih:' + a.hash;
  const liar = await stranger(t, client, bare, (wire) => wire.have(ABSURD));
  mac.torrent.add(bare + '&x.pe=' + liar.address);
  await until('the stranger to have spoken', () => liar.said);
  await wait(200);
  assert.equal(mac.live().pieces.length, 0, 'no file list yet');
  mac.live().addPeer('127.0.0.1:' + a.client.torrentPort);
  await until('the whole film', () => mac.live().progress === 1);
  assert.equal(counted(mac.live()), mac.live().pieces.length);
});
