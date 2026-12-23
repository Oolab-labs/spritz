'use strict';
// "Is this download fast enough for the film?" was asked of the speed of the last few seconds, so one burst or one gap
// flipped the answer, and with it the warning under the film. And a film just opened was measured against the length
// of the film before, which the player goes on reporting until it has the new one open (seen: 2400 s kept after a
// change of episode). The pace is now the average of the last half minute of this file, and a length counts only once
// it is this file's.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createPace } = require('../src/main/download-pace');

const KB = 1024, FILM = { length: 600 * 1000 * KB }, LONG = 2400; // needs 250 KB/s
// One reading a second: `rates` are KB/s, each for one second. Returns the answers given second by second.
function run(pace, file, rates, more) {
  const out = [];
  for (const kb of rates) {
    run.t += 1000; run.got += kb * KB;
    out.push(pace.health(Object.assign({ file, downloaded: run.got, instantBps: kb * KB, bufferedBytesAhead: 20 * 250 * KB, durationSec: LONG, timedFile: file, now: run.t }, more)));
  }
  return out;
}
const fresh = () => { run.t = 0; run.got = 0; return createPace(); };
const fill = (n, kb) => Array.from({ length: n }, () => kb);

test('a two-second gap in a download that keeps up does not turn it into one that will stall', () => {
  const answers = run(fresh(), FILM, [...fill(30, 300), 0, 0, ...fill(5, 300)]);
  assert.deepEqual([...new Set(answers.slice(10).map((h) => h.sustainable))], [true]);
  assert.deepEqual([...new Set(answers.slice(10).map((h) => h.risk))], ['low']);
});

test('one burst in a download that is too slow does not make it fast enough', () => {
  const answers = run(fresh(), FILM, [...fill(30, 100), 2000, ...fill(5, 100)]);
  assert.deepEqual([...new Set(answers.slice(10).map((h) => h.sustainable))], [false]);
});

test('a real change is followed within the half minute', () => {
  const answers = run(fresh(), FILM, [...fill(30, 300), ...fill(40, 100)]);
  assert.equal(answers[29].sustainable, true); assert.equal(answers[69].sustainable, false);
  assert.ok(answers.findIndex((h, i) => i >= 30 && h.sustainable === false) <= 45, 'noticed within a quarter of a minute here');
});

test('in the first seconds, with too little to average, it is the speed of the moment, as before', () => {
  const answers = run(fresh(), FILM, [400, 400, 100]);
  assert.deepEqual(answers.map((h) => h.sustainable), [true, true, false]);
});

test('another file starts its own average', () => {
  const pace = fresh(), next = { length: FILM.length };
  run(pace, FILM, fill(30, 2000)); run.got = 0;
  const answers = run(pace, next, fill(8, 100), { timedFile: next });
  assert.equal(answers[7].sustainable, false, 'the fast film before does not count for this one');
});

test('a film just opened is not measured against the length of the film before', () => {
  const pace = fresh(), next = { length: FILM.length / 4 }; // a short one: at the old length it would look four times too easy
  run(pace, FILM, fill(10, 300)); run.got = 0;
  const waiting = run(pace, next, fill(6, 100), { timedFile: FILM });
  assert.deepEqual([...new Set(waiting.map((h) => h.known))], [false], 'its own length is not known yet');
  const known = run(pace, next, fill(6, 100), { timedFile: next, durationSec: 600 });
  assert.equal(known[5].known, true); assert.equal(known[5].sustainable, false);
});

// The real torrent engine and the real WebTorrent, on this machine only: the engine asks the rule above, with the file
// that is playing and the file whose length the player has reported.
const { swarm } = require('./helpers/swarm');
test('the engine: a film just chosen has no answer until the player reports its own length', { timeout: 60000 }, async (t) => {
  const s = await swarm(t), friend = await s.friend({ 'Show.S01E01.mkv': 6, 'Show.S01E02.mkv': 6 }), mac = s.spritz();
  mac.torrent.add(friend.magnet); await mac.next('torrent:metadata', 20000);
  const first = mac.next('torrent:ready', 30000); mac.torrent.selectFile(0); const { url } = await first;
  mac.torrent.opened(url); mac.torrent.setPlayhead(0.01, 2400);
  const one = await mac.next('torrent:progress', 5000); assert.equal(one.health.known, true, 'the film that is open, with its length');
  const second = mac.next('torrent:ready', 30000); mac.torrent.selectFile(1); await second;
  const two = await mac.next('torrent:progress', 5000);
  assert.equal(two.health.known, false, 'the next one is not measured against 2400 s, the length of the one before');
  mac.torrent.opened(mac.events.filter((e) => e.type === 'torrent:ready').pop().url); mac.torrent.setPlayhead(0.01, 1300);
  const three = await mac.next('torrent:progress', 5000); assert.equal(three.health.known, true);
});
