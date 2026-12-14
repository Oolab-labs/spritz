'use strict';

// Review 2026-12-14 (REVIEW-fixes-188-199, cross-1 / dlna-2): the start-Seek retries of #189 were tied
// to the TV, not to the load. The LG answers 701 to a Seek while it is still TRANSITIONING, so a cast
// from 50:00 keeps retrying for a few seconds. Stop and cast another film to the same TV in that window
// and `current` is that TV again, so the old retries passed their check and sent the new film to 50:00.

const { test } = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fakeRenderer } = require('./fake-devices');

// Per-file cache path — see the note in cast-dlna.test.js. Must be set before dlna.js loads.
const CACHE = path.join(os.tmpdir(), 'spritz-test-cache-stale-start-seek.json');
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
const MEDIA = { url: 'http://127.0.0.1:1/x.mkv', title: 't', contentType: 'video/x-matroska', duration: 6000 };
const settle = (ms) => new Promise((r) => setTimeout(r, ms));
const loaded = (dlna, loc, media) => new Promise((res) => dlna.load(loc, media, res));

test("a superseded cast's start-Seek retries never reach the newer cast on the same TV", async (t) => {
  const r = await fakeRenderer({ behaviour: 'ok', seekFaults: 3 });
  seed(r.location);
  const dlna = require('../src/main/dlna.js')();
  t.after(() => { dlna.teardown(); r.srv.close(); restore(); });
  await withDevice(dlna, r.location, async () => {
    await loaded(dlna, r.location, Object.assign({ startSec: 3000 }, MEDIA)); // film A from 50:00
    dlna.stop();
    await loaded(dlna, r.location, Object.assign({ startSec: 0 }, MEDIA));    // film B from the start
    const before = r.seeks().length;
    await settle(400);
    assert.deepEqual(r.seeks().slice(before), [], 'film A\'s retries seeked film B');
  });
});

test('a newer cast that does start mid-film still gets its own start Seek', async (t) => {
  const r = await fakeRenderer({ behaviour: 'ok', seekFaults: 1 });
  seed(r.location);
  const dlna = require('../src/main/dlna.js')();
  t.after(() => { dlna.teardown(); r.srv.close(); restore(); });
  await withDevice(dlna, r.location, async () => {
    await loaded(dlna, r.location, Object.assign({ startSec: 3000 }, MEDIA));
    dlna.stop();
    await loaded(dlna, r.location, Object.assign({ startSec: 600 }, MEDIA));
    await settle(400);
    const targets = r.seeks();
    assert.equal(targets.at(-1), '00:10:00', 'the newer cast ended up somewhere else');
    assert.ok(!targets.slice(targets.indexOf('00:10:00')).includes('00:50:00'), 'an old retry came after the new Seek');
  });
});
