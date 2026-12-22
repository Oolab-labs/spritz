'use strict';
// The debug log has to answer "why is it slow?": who is sending, who is holding back, and what goes out to others. On
// 2026-12-22 a film stalled with two people connected and the log could not say which of those it was.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { swarm, until, wait } = require('./helpers/swarm');
const createSwarmLog = require(path.join(process.env.SPRITZ_TEST_APP_ROOT || path.join(__dirname, '..'), 'src/main/swarm-log.js'));
const KB = 1024, MB = 1048576, ALL = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], E1 = { _startPiece: 0, _endPiece: 4 };

// A pack of two episodes, ten pieces in all, and the people connected to it. The clock only moves when told to.
function rig() {
  const lines = [], clock = { t: 0 }, handlers = {}, mine = new Set(); let n = 0;
  const s = createSwarmLog((l) => lines.push(l), () => clock.t);
  const torrent = { wires: [], pieces: ALL.map(() => null), bitfield: { get: (i) => mine.has(i) }, downloadSpeed: 0, received: 0, on: (name, fn) => { handlers[name] = fn; } };
  // `gives`: bytes a second.
  const person = ({ has = ALL, gives = 0, takes = 0, ...o } = {}) => { n++; const w = Object.assign({ peerId: 'id' + n, remoteAddress: '1.1.1.' + n, remotePort: 1, type: 'tcpOutgoing', peerPieces: { get: (i) => has.includes(i) },
    isSeeder: true, amInterested: true, peerChoking: false, amChoking: true, peerInterested: false, requests: [1], downloaded: 0, uploaded: 0, gives, takes }, o);
    return Object.assign(w, { downloadSpeed: () => w.gives, uploadSpeed: () => w.takes }); };
  const run = (seconds, facts) => { for (let i = 0; i < seconds; i++) { clock.t += 1000; for (const w of new Set(torrent.wires)) { w.downloaded += w.gives; w.uploaded += w.takes; torrent.received += w.gives; }
    torrent.downloadSpeed = [...new Set(torrent.wires)].reduce((sum, w) => sum + w.gives, 0); s.tick(torrent, { file: E1, ...facts }); } };
  return { s, lines, torrent, person, run, clock, mine, joins: (...a) => a.forEach((w) => handlers.wire && handlers.wire(w)), found: (...a) => a.forEach((x) => handlers.peer(x)), last: () => lines.filter((l) => l.startsWith('swarm: in')).pop(),
    end: () => { s.end(torrent); return lines.at(-1); }, names: () => lines.filter((l) => l.startsWith('swarm:   ')) };
}
const need = { need: 200 * KB };

test('someone still downloading who holds back is told apart from someone who is only slow', () => {
  const r = rig(); r.s.follow(r.torrent); r.found('1.1.1.1:1', '1.1.1.2:1', '1.1.1.3:1', '9.9.9.9:1');
  const slow = r.person({ gives: 90 * KB }), mean = r.person({ has: [0, 1, 2], peerChoking: true, takes: 3 * KB, peerInterested: true, amChoking: false }), waiting = r.person({ has: [7], peerInterested: true });
  r.torrent.wires = [slow, mean, waiting]; r.run(21, need);
  assert.equal(r.last(), 'swarm: in 90 KB/s of 200 KB/s needed, out 3 KB/s | connected 3, reached 3 of 4 found | sending 1, not answering 0, holding back 1, not asked 0, without what we need 1 | want data from us 2, served 1 | so far in 1.8 MB, out 0.1 MB');
  assert.deepEqual(r.names().slice(-3), ['swarm:   A has it all, sending 90 KB/s for 0:20, gave us 1.8 MB, got 0.0 MB from us',
    'swarm:   B lacks some or all of it, holding back for 0:20, gave us 0.0 MB, got 0.1 MB from us', 'swarm:   C lacks some or all of it, without what we need for 0:20, gave us 0.0 MB, got 0.0 MB from us']);
});

test('the summary says where the slow time went', () => {
  const r = rig(); r.s.follow(r.torrent); r.run(6, need); // nobody
  const a = r.person({ peerChoking: true }), b = r.person({ peerChoking: true }); r.torrent.wires = [a]; r.run(30, need); // holding back
  a.peerChoking = false; r.torrent.wires = [a, b]; r.run(4, need); // one asked who does not answer, one holding back: the first is the one to look at
  a.requests = []; b.peerChoking = false; b.requests = []; r.run(3, need); // neither was asked
  a.requests = [1]; a.gives = 50 * KB; r.run(60, need); // too slow
  a.gives = 900 * KB; r.run(100, need); r.run(100, { ...need, complete: true });
  assert.equal(r.end(), 'swarm total: 5:03 open, in 178.7 MB, out 0.0 MB | reached 2 of 2 found | slower than the film for 1:42: nobody connected 0:05, not answering 0:04, holding back 0:30, not asked 0:03, sending too slowly 1:00 | held back at some point: 0 with part of it, 1 with it all');
});

test('someone who has another episode only is not blamed for this one', () => {
  for (const peerChoking of [true, false]) {
    const r = rig(); r.torrent.wires = [r.person({ has: [5, 6, 7, 8, 9], peerChoking, requests: [] })]; r.run(12, need);
    assert.match(r.last(), /not answering 0, holding back 0, not asked 0, without what we need 1/); assert.match(r.end(), /for 0:11: nobody has what we need 0:11 \| held back at some point: 0 with part of it, 0 with it all/);
  }
  const r = rig(); r.torrent.wires = [r.person({ has: [0], peerChoking: true })]; r.mine.add(0); r.run(2, need);
  assert.match(r.last(), /without what we need 1/, 'what they have of it is here already');
  const end = rig(); end.torrent.wires = [end.person({ has: [4], peerChoking: true })]; end.run(1, need); assert.match(end.last(), /holding back 1/, 'its very last piece counts too');
});

test('"has it all" is counted from the pieces, not taken from the library, which says so of people who have half', () => {
  const r = rig(), growing = [0, 1, 2]; r.torrent.wires = [r.person({ has: growing, isSeeder: true, peerChoking: true })]; r.run(1, need); assert.match(r.lines.at(-1) + r.end(), /0 with it all/);
  const later = rig(); later.torrent.wires = [later.person({ has: growing, peerChoking: true })]; later.run(1, need); growing.push(3, 4, 5, 6, 7, 8, 9); later.run(10, need); assert.match(later.lines.at(-1), /A has it all/);
  later.torrent.wires = [later.person({ peerId: 'id1', has: [], peerChoking: true })]; later.run(10, need); assert.match(later.lines.at(-1), /A has it all/, 'back, and not yet said again what they have');
  const early = rig(); early.torrent.pieces = []; early.torrent.wires = [early.person({ peerChoking: true })]; early.run(1, need); assert.match(early.lines.at(-1), /A lacks some or all of it/, 'nothing is known before the file list');
});

test('before the film has started its length is not known: everybody is listed, and the summary says how long that was', () => {
  const r = rig(); r.torrent.wires = [r.person({ peerChoking: true })]; r.run(20, {});
  assert.doesNotMatch(r.lines.join('\n'), /needed/); assert.match(r.lines.at(-1), /A has it all, holding back for 0:10/);
  assert.match(r.end(), /slower than the film for 0:00, not started for 0:19 \| held back at some point: 0 with part of it, 1 with it all/);
});

test('time nobody was watching the swarm is not slow time: the episode list, or the Mac asleep', () => {
  const r = rig(); r.torrent.wires = [r.person({ peerChoking: true })]; r.s.follow(r.torrent); r.clock.t += 600000; r.run(11, need);
  r.clock.t += 8 * 3600000; r.run(10, need); assert.match(r.end(), /slower than the film for 0:21: holding back 0:21/);
});

test('a line every ten seconds while downloading, one a minute once the file is here, and names only when it is slow', () => {
  const r = rig(); r.torrent.wires = [r.person({ gives: 900 * KB })]; r.run(60, need); assert.equal(r.lines.length, 6);
  r.torrent.wires[0].gives = 0; r.lines.length = 0; r.run(180, { ...need, complete: true }); assert.equal(r.lines.length, 3); assert.match(r.lines[0], /the file is complete/); r.lines.length = 0;
  r.torrent.wires = Array.from({ length: 30 }, () => r.person({ peerChoking: true })); r.run(60, need);
  assert.equal(r.names().filter((l) => /holding back for/.test(l)).length, 6 * 8); assert.match(r.lines.at(-1), /and 22 more/);
});

test('someone who sends a little now and then is sending, until they have been silent for ten seconds', () => {
  const r = rig(), a = r.person({}); r.torrent.wires = [a]; for (let i = 0; i < 5; i++) { a.gives = 16 * KB; r.run(1, need); a.gives = 0; r.run(7, need); }
  assert.match(r.last(), /sending 1, not answering 0, holding back 0/); r.run(12, need); assert.match(r.last(), /sending 0, not answering 1, holding back 0/);
  a.gives = 16 * KB; r.run(1, need); a.gives = 0; a.peerChoking = true; r.run(10, need); assert.match(r.last(), /sending 0, not answering 0, holding back 1/, 'holding back is known at once');
});

test('one person is one person: back under a new name, or connected twice', () => {
  const r = rig(), back = () => r.person({ peerId: 'new' + Math.random(), remoteAddress: '7.7.7.7', peerChoking: true, gives: 100 * KB }); r.s.follow(r.torrent); r.found('7.7.7.7:1');
  for (let i = 0; i < 3; i++) { r.torrent.wires = [back()]; r.run(10, need); }
  assert.match(r.last(), /connected 1, reached 1 of 1 found \|/); assert.match(r.lines.at(-1), /A .*gave us 2\.\d MB/);
  const d = rig(), out = d.person({ peerId: 'same', gives: 100 * KB }), incoming = d.person({ peerId: 'same', gives: 50 * KB, type: 'tcpIncoming' }); d.torrent.wires = [out, incoming]; d.run(31, need);
  assert.equal(d.names().length, 4); assert.match(d.names().at(-1), /A has it all, sending 150 KB\/s for 0:30, gave us 4\.5 MB/); assert.match(d.last(), /connected 1, reached 1 of 1 found/);
  incoming.gives = 0; incoming.peerChoking = true; d.run(20, need); assert.match(d.last(), /sending 1, not answering 0, holding back 0/, 'one of the two is enough');
});

test('people who came to us are not counted among those we found', () => {
  const r = rig(); r.s.follow(r.torrent); r.found('5.5.5.1:1', '5.5.5.2:1', '5.5.5.3:1'); r.torrent.wires = [r.person({ type: 'tcpIncoming' })]; r.run(1, need);
  assert.match(r.last(), /connected 1, reached 0 of 3 found, 1 more came to us/);
});

test('one torrent at a time: a closed one says nothing more, and one never watched says nothing', () => {
  const r = rig(); r.s.follow(r.torrent); r.s.end(r.torrent); assert.deepEqual(r.lines, []);
  r.run(1, {}); const other = { ...r.torrent, wires: [] }, totals = () => r.lines.filter((l) => l.startsWith('swarm total')).length;
  r.s.follow(other); r.s.tick(other, { file: E1 }); r.s.end(r.torrent); assert.equal(totals(), 0, 'not the one being followed');
  r.s.end(other); r.s.end(other); assert.equal(totals(), 1);
});

test('"for" is time they were here in that state: not while away, and not the hours the Mac slept', () => {
  const r = rig(), a = r.person({ peerId: 'a', remoteAddress: '3.3.3.3', peerChoking: true }); r.torrent.wires = [a]; r.run(4, need); r.torrent.wires = []; r.run(34, need);
  r.torrent.wires = [r.person({ peerId: 'a2', remoteAddress: '3.3.3.3', peerChoking: true })]; r.run(13, need); assert.match(r.lines.at(-1), /A has it all, holding back for 0:12,/);
  r.clock.t += 8 * 3600000; r.run(10, need); assert.match(r.lines.at(-1), /holding back for 0:1\d,/);
});

test('everybody starts by holding back: it counts once it goes on, or comes back', () => {
  const r = rig(), quick = r.person({ peerChoking: true }), never = r.person({ peerChoking: true }), turns = r.person({}); r.torrent.wires = [quick, never, turns];
  r.run(3, need); quick.peerChoking = false; quick.gives = 5 * KB; turns.peerChoking = true; r.run(2, need); turns.peerChoking = false; r.run(10, need);
  assert.match(r.end(), /held back at some point: 0 with part of it, 2 with it all/);
});

test('what went out is what left the Mac, not what is still waiting to', () => {
  const r = rig(), w = r.person({ peerInterested: true, amChoking: false }), queue = { buffered: 4 * MB }; w._readableState = queue; r.torrent.wires = [w]; w.uploaded = 4 * MB; r.run(1, need);
  assert.match(r.last(), /out 0 KB\/s .*out 0\.0 MB/); queue.buffered = 3 * MB; r.run(10, need); assert.match(r.last(), /out 102 KB\/s .*out 1\.0 MB/);
  queue.buffered = 3.5 * MB; r.run(10, need); assert.match(r.last(), /out 0 KB\/s .*out 1\.0 MB/, 'other messages wait there too: nothing comes back');
  r.torrent.wires = []; r.run(10, need); assert.match(r.last(), /out 0 KB\/s .*out 1\.0 MB/);
});

test('someone who answered and left between two looks was reached', () => {
  const r = rig(); r.s.follow(r.torrent); r.found('8.8.8.1:1', '8.8.8.2:1'); r.joins(r.person({ remoteAddress: '8.8.8.1' })); r.run(1, need);
  assert.match(r.last(), /connected 0, reached 1 of 2 found \|/);
  const other = { ...r.torrent, on() {} }; r.s.follow(other); r.joins(r.person()); r.s.tick(other, { file: E1 }); assert.match(r.last(), /reached 0 of 0 found/, 'not on the one after it');
});

test('once the file is here nobody is judged: they may be sending the next episode', () => {
  const r = rig(); r.torrent.wires = [r.person({ gives: 500 * KB })]; ALL.forEach((i) => r.mine.add(i)); r.run(1, { ...need, complete: true });
  assert.match(r.last(), /^swarm: in 500 KB\/s \(the file is complete\), out 0 KB\/s \| connected 1, reached 1 of 1 found \| want data/);
});

test('one address coming back to us under new names is one person', () => {
  const r = rig(); for (let i = 0; i < 3; i++) { r.torrent.wires = [r.person({ peerId: 'in' + i, remoteAddress: '9.9.9.9', remotePort: 5000 + i, type: 'tcpIncoming' })]; r.run(10, need); }
  assert.match(r.last(), /connected 1, reached 0 of 0 found, 1 more came to us/);
});

test('for real: Spritz logs what it passes on, and who starts holding back', async (t) => {
  const { friend, spritz, client } = await swarm(t, { debug: true }), a = await friend({ 'Private title.mkv': 60 }, { limit: 3 * MB });
  const mac = spritz({ modules: { './swarm-log': (log) => createSwarmLog(log, () => Date.now() * 10) } }); // ten seconds pass in one
  const said = (re) => mac.log.filter((l) => re.test(l));
  const ready = mac.next('torrent:ready'), listed = mac.next('torrent:metadata'); mac.torrent.add(a.magnet + '&x.pe=127.0.0.1:1'); await listed; await wait(300);
  mac.torrent.setPlayhead(0.5, 7200); const { url } = await ready; mac.torrent.setPlayhead(0.5, 7200); await wait(2500);
  assert.equal(said(/needed/).length, 0, 'the player still has the film before this one: its length says nothing about this one'); mac.torrent.opened(url);
  mac.torrent.setPlayhead(0, 1); // a film that needs all of it within a second: always too slow
  // Someone who can only get it from us, and has none of it when they arrive.
  const other = client({}).add(a.torrent.torrentFile, { path: require('fs').mkdtempSync(path.join(mac.home, 'other-')) });
  other.once('infoHash', () => other.addPeer('127.0.0.1:' + mac.clientOf().torrentPort));
  await until('something passed on', () => said(/connected 2, reached 1 of 2 found, 1 more came to us.*want data from us 1, served 1 \| so far in \d+\.\d MB, out (?!0\.0)/)[0], 25000);
  assert.ok(said(/of 61444 KB\/s needed/).length); assert.ok(said(/A has it all, sending \d+ KB\/s/).length); assert.ok(said(/B lacks some or all of it/).length); assert.equal(said(/B has it all/).length, 0);
  // Now the one with the film stops serving us, as a busy one does.
  a.torrent._rechoke = () => {}; for (const w of a.torrent.wires) w.choke();
  await until('the one holding back', () => said(/A has it all, holding back for/)[0], 25000);
  mac.torrent.cancel();
  assert.match(said(/swarm total/)[0], /held back at some point: \d with part of it, 1 with it all/);
  assert.doesNotMatch(said(/swarm/).join('\n'), /127\.0\.0\.1|Private title|\.mkv/);
});
