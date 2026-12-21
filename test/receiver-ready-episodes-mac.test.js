'use strict';
// Episodes from the Ready screen, Mac side: the list goes with the offer, and a picked row becomes that file's key.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const ready = require('../src/main/receiver-ready-episodes');

const FILES = ['Show.S01E01.mkv', 'Show.S01E02.Pilot.mkv', 'Show.S01E03.mkv'];
const sib = async (p) => (p === '/m/Show.S01E02.Pilot.mkv' ? { dir: '/m', files: FILES, index: 1 } : null);

test('a local file in a folder: the offer carries the labelled list, on that file', async () => {
  const l = await ready.listForKey('/m/Show.S01E02.Pilot.mkv', sib);
  assert.equal(l.show, 'Show');
  assert.equal(l.now, 1);
  assert.deepEqual(l.items.map((i) => i.label), ['Episode 1', 'Episode 2 · Pilot', 'Episode 3']);
  assert.equal('first' in l, false, 'the window offset stays on the Mac');
});

test('a picked row is the key of that file; out of range, a lone file or a torrent is nothing', async () => {
  assert.equal(await ready.keyForRow('/m/Show.S01E02.Pilot.mkv', 2, sib), '/m/Show.S01E03.mkv');
  assert.equal(await ready.keyForRow('/m/Show.S01E02.Pilot.mkv', 7, sib), null);
  assert.equal(await ready.listForKey('/m/other.mkv', sib), null);
  assert.equal(await ready.listForKey('magnet:?xt=urn:btih:abc#3', sib), null);
});
