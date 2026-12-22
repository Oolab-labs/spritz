'use strict';
// The debug log has to answer "why is it slow?": who is sending, who is holding back, and what goes out to others. On
// 2026-12-22 a film stalled with two people connected and the log could not say which of those it was.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { swarm, until } = require('./helpers/swarm');
const createSwarmLog = require(path.join(process.env.SPRITZ_TEST_APP_ROOT || path.join(__dirname, '..'), 'src/main/swarm-log.js'));
const KB = 1024, MB = 1048576;

// One torrent and the people connected to it, with a clock that only moves when told to.
function rig() {
  const lines = [], clock = { t: 0 }, handlers = {};
  const s = createSwarmLog((l) => lines.push(l), () => clock.t);
  const torrent = { wires: [], downloadSpeed: 0, uploadSpeed: 0, received: 0, uploaded: 0, on: (name, fn) => { handlers[name] = fn; } };
  const person = (o) => Object.assign({ peerId: 'id' + Math.random(), type: 'tcpOutgoing', isSeeder: false, amInterested: true, peerChoking: false, amChoking: true, peerInterested: false, requests: [1], downloaded: 0, uploaded: 0, downloadSpeed: () => 0 }, o);
  const run = (seconds, facts) => { for (let i = 0; i < seconds; i++) { clock.t += 1000; s.tick(torrent, facts); } };
  return { s, lines, torrent, person, run, found: (...a) => a.forEach((x) => handlers.peer(x)), last: () => lines.filter((l) => l.startsWith('swarm: in')).pop() };
}

test('someone still downloading who holds back is told apart from someone who is only slow', () => {
  const r = rig(); r.s.follow(r.torrent); r.found('1.1.1.1:1', '2.2.2.2:2', '3.3.3.3:3');
  const slow = r.person({ isSeeder: true, downloadSpeed: () => 90 * KB, downloaded: 12 * MB }), mean = r.person({ peerChoking: true, downloaded: 3 * MB, uploaded: 0.2 * MB, peerInterested: true, amChoking: false });
  const waiting = r.person({ amInterested: false, peerInterested: true, amChoking: true });
  Object.assign(r.torrent, { wires: [slow, mean, waiting], downloadSpeed: 90 * KB, uploadSpeed: 3 * KB, received: 15 * MB, uploaded: 0.2 * MB });
  r.run(21, { need: 200 * KB });
  assert.match(r.last(), /in 90 KB\/s of 200 KB\/s needed, out 3 KB\/s \| connected 3, reached 3 of 3 found, 0 came to us \| sending 1, holding back 1, not answering 0, not asked 0, nothing we need 1/);
  assert.match(r.last(), /want data from us 2, served 1 \| so far in 15\.0 MB, out 0\.2 MB/);
  assert.equal(r.lines.at(-3), 'swarm:   A has it all, sending 90 KB/s for 0:20, gave us 12.0 MB, got 0.0 MB from us');
  assert.equal(r.lines.at(-2), 'swarm:   B is still downloading, holding back for 0:20, gave us 3.0 MB, got 0.2 MB from us');
});

test('the summary says where the slow time went', () => {
  const r = rig(), need = { need: 200 * KB }; r.s.follow(r.torrent);
  r.run(5, need);                                                                       // nobody
  const a = r.person({ peerChoking: true }); r.torrent.wires = [a]; r.run(30, need);    // all holding back
  a.peerChoking = false; r.run(4, need);                                                // asked, no answer
  a.downloadSpeed = () => 50 * KB; r.torrent.downloadSpeed = 50 * KB; r.run(60, need);  // too slow
  r.torrent.downloadSpeed = 900 * KB; r.run(100, need);                                 // fine
  r.run(100, { ...need, complete: true });
  r.torrent.received = 9 * MB; r.torrent.uploaded = MB; r.s.end(r.torrent);
  assert.equal(r.lines.at(-1), 'swarm total: 4:59 open, in 9.0 MB, out 1.0 MB | reached 1 of 1 found, 0 came to us | slower than the film for 1:39: nobody connected 0:05, all holding back 0:30, nobody answering 0:04, sending too slowly 1:00 | held back at some point: 1 still downloading, 0 with it all');
});

test('a line every ten seconds while downloading, one a minute once the file is here, and names only when it is slow', () => {
  const r = rig(); r.torrent.wires = [r.person({ downloadSpeed: () => 900 * KB })]; r.torrent.downloadSpeed = 900 * KB;
  r.run(60, { need: 200 * KB }); assert.equal(r.lines.length, 6);
  r.torrent.downloadSpeed = 0; r.lines.length = 0; r.run(180, { need: 200 * KB, complete: true });
  assert.equal(r.lines.length, 3); assert.match(r.lines[0], /the file is complete/); r.lines.length = 0;
  r.torrent.wires = Array.from({ length: 30 }, () => r.person({ peerChoking: true })); r.run(60, { need: 200 * KB });
  assert.equal(r.lines.filter((l) => /holding back for/.test(l)).length, 6 * 8); assert.match(r.lines.at(-1), /and 22 more/);
});

test('without knowing how long the film is, nothing is called too slow', () => {
  const r = rig(); r.torrent.wires = [r.person({})]; r.run(20, {}); r.s.end(r.torrent);
  assert.doesNotMatch(r.lines.join('\n'), /needed/); assert.match(r.lines.at(-1), /slower than the film for 0:00 \|/);
});

test('someone who drops and comes back is one person, with what they gave before', () => {
  const r = rig(), a = r.person({ peerId: 'same', downloaded: 5 * MB, peerChoking: true, type: 'tcpIncoming' }); r.torrent.wires = [a]; r.run(3, { need: KB });
  r.torrent.wires = [r.person({ peerId: 'same', downloaded: 2 * MB, peerChoking: true, type: 'tcpIncoming' })]; r.run(10, { need: KB });
  assert.match(r.lines.at(-1), /^swarm: {3}A .*gave us 7\.0 MB/); assert.match(r.last(), /reached 1 of 1 found, 1 came to us/);
});

test('one torrent at a time: a closed one says nothing more, and one never watched says nothing', () => {
  const r = rig(); r.s.follow(r.torrent); r.s.end(r.torrent); assert.deepEqual(r.lines, []);
  r.run(1, {}); const other = { wires: [], on() {} }, totals = () => r.lines.filter((l) => l.startsWith('swarm total')).length;
  r.s.follow(other); r.s.tick(other); r.s.end(r.torrent); assert.equal(totals(), 0, 'not the one being followed');
  r.s.end(other); r.s.end(other); assert.equal(totals(), 1);
});

test('for real: Spritz logs what it passes on, and who starts holding back', async (t) => {
  const { friend, spritz, client } = await swarm(t, { debug: true }), a = await friend({ 'Private title.mkv': 60 }, { limit: 3 * MB });
  const mac = spritz({ modules: { './swarm-log': (log) => createSwarmLog(log, () => Date.now() * 10) } }); // ten seconds pass in one
  const said = (re) => mac.log.filter((l) => re.test(l));
  const ready = mac.next('torrent:ready'); mac.torrent.add(a.magnet); await ready;
  mac.torrent.setPlayhead(0, 1); // a film that needs all of it within a second: always too slow
  // Someone who can only get it from us.
  const other = client({}).add(a.torrent.torrentFile, { path: require('fs').mkdtempSync(path.join(mac.home, 'other-')) });
  other.once('infoHash', () => other.addPeer('127.0.0.1:' + mac.clientOf().torrentPort));
  await until('something passed on', () => said(/connected 2.* 1 came to us.*want data from us 1, served 1 \| so far in \d+\.\d MB, out (?!0\.0)/)[0], 25000);
  assert.ok(said(/A has it all, sending \d+ KB\/s/).length);
  // Now the one with the film stops serving us, as a busy one does.
  a.torrent._rechoke = () => {}; for (const w of a.torrent.wires) w.choke();
  await until('the one holding back', () => said(/A has it all, holding back for/)[0], 25000);
  mac.torrent.cancel();
  assert.match(said(/swarm total/)[0], /held back at some point: 0 still downloading, 1 with it all/);
  assert.doesNotMatch(said(/swarm/).join('\n'), /127\.0\.0\.1|Private title|\.mkv/);
});
