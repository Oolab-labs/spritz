'use strict';

// A DLNA cast must start where the Mac was, not at 0:00.
//
// Cast audit 2026-12-14 (LG webOS, dev build of 13816e9): resuming a film at 9:00 and casting it to
// the TV over DLNA, the TV reported 0, 2, 3 … s — every DLNA resume and seek-back cell failed 4/4.
// dlna.load() sent Stop → SetAVTransportURI → Play and nothing else, and main never passed a position.
// Then the TV's early clock overwrote Continue Watching within ~5 s, and Stop handed the Mac back at it.

const { test } = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fakeRenderer } = require('./fake-devices');

// Per-file cache path — see the note in cast-dlna.test.js. Must be set before dlna.js loads.
const CACHE = path.join(os.tmpdir(), 'spritz-test-cache-start-position.json');
process.env.SPRITZ_DLNA_CACHE = CACHE;
let saved = null;
function seed(loc) {
  try { saved = fs.readFileSync(CACHE, 'utf8'); } catch (e) { saved = null; }
  fs.writeFileSync(CACHE, JSON.stringify([{ location: loc, host: new URL(loc).hostname, name: 'Fake DLNA Renderer' }]));
}
function restore() {
  try { if (saved === null) fs.unlinkSync(CACHE); else fs.writeFileSync(CACHE, saved); } catch (e) {}
}
function withDevice(dlna, loc, fn) {
  return new Promise((resolve, reject) => {
    let done = false;
    const t = setTimeout(() => { if (!done) { done = true; reject(new Error('fake never registered')); } }, 12000);
    dlna.on('devices', (l) => {
      if (done || !l.some((d) => d.location === loc)) return;
      done = true; clearTimeout(t); resolve(fn());
    });
    dlna.startDiscovery();
  });
}
const MEDIA = { url: 'http://127.0.0.1:1/x.mkv', title: 't', contentType: 'video/x-matroska', duration: 600 };
const settle = (ms) => new Promise((r) => setTimeout(r, ms));
const loadAndWait = (dlna, loc, media) => withDevice(dlna, loc, () => new Promise((resolve, reject) =>
  dlna.load(loc, media, (err) => (err ? reject(err) : resolve()))));

test('a cast from 9:00 seeks the TV to 9:00 after Play', async (t) => {
  const r = await fakeRenderer({ behaviour: 'ok' });
  if (!r.location) return t.skip('no LAN address on this machine');
  seed(r.location);
  const dlna = require('../src/main/dlna.js')();
  try {
    await loadAndWait(dlna, r.location, Object.assign({ startSec: 540.4 }, MEDIA));
    await settle(300);
    const calls = r.calls();
    assert.ok(calls.indexOf('Seek') > calls.indexOf('Play'), 'a Seek must follow Play (calls: ' + calls.join(',') + ')');
    assert.deepStrictEqual(r.seeks(), ['00:09:00'], 'the Seek must target the Mac\'s position');
  } finally { dlna.teardown(); r.srv.close(); restore(); }
});

test('a Seek the TV refuses while it is still starting is retried until it lands', async (t) => {
  const r = await fakeRenderer({ behaviour: 'ok', seekFaults: 2 });
  if (!r.location) return t.skip('no LAN address on this machine');
  seed(r.location);
  const dlna = require('../src/main/dlna.js')();
  try {
    await loadAndWait(dlna, r.location, Object.assign({ startSec: 3725 }, MEDIA));
    await settle(4000);
    assert.deepStrictEqual(r.seeks(), ['01:02:05', '01:02:05', '01:02:05'], 'two 701s, then the third Seek is accepted');
  } finally { dlna.teardown(); r.srv.close(); restore(); }
});

test('a cast from the start sends no Seek', async (t) => {
  const r = await fakeRenderer({ behaviour: 'ok' });
  if (!r.location) return t.skip('no LAN address on this machine');
  seed(r.location);
  const dlna = require('../src/main/dlna.js')();
  try {
    await loadAndWait(dlna, r.location, Object.assign({ startSec: 0.8 }, MEDIA));
    await settle(300);
    assert.deepStrictEqual(r.seeks(), [], 'nothing to seek to');
  } finally { dlna.teardown(); r.srv.close(); restore(); }
});

// While the TV has not yet reached the start position, its clock must not stand in for the Mac's
// place: not in Continue Watching, and not as the hand-back position.
const startGate = (...a) => require('../src/main/dlna-start.js').dlnaStartGate(...a);

test('the TV clock is held back until it reaches the start position', () => {
  let now = 1000;
  const gate = startGate(540, () => now);
  assert.strictEqual(gate(0), false, 'TV still at 0:00 → hold');
  assert.strictEqual(gate(4), false);
  now += 5000;
  assert.strictEqual(gate(537), true, 'TV reached ~9:00 → pass');
  assert.strictEqual(gate(3), true, 'once reached, later positions pass (the user may seek back on the TV)');
});

test('the hold gives up after 30 s, so a TV that cannot seek still reports where it really is', () => {
  let now = 0;
  const gate = startGate(540, () => now);
  assert.strictEqual(gate(10), false);
  now = 31000;
  assert.strictEqual(gate(40), true);
});

test('a cast from the start holds nothing back', () => {
  const gate = startGate(0, () => 0);
  assert.strictEqual(gate(2), true);
});
