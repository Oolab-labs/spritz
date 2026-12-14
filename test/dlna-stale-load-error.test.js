'use strict';
// Sweep 2026-12-14 (SWEEP-partial-output-2026-12-14.md): a DLNA load whose SetAVTransportURI (or Play)
// fails AFTER the user stopped the cast or started a newer one still emitted the module's global 'error'.
// main forwards every one to the renderer, which hands back / clears the spinner of whatever cast is
// current: a false "TV rejected the file" after a stop, or the newer cast torn down on the Mac while the
// TV keeps playing. Only the load's own callback was guarded (by main's castAttempt).
const { test } = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fakeRenderer } = require('./fake-devices');

const CACHE = path.join(os.tmpdir(), 'spritz-test-cache-stale-load.json');
process.env.SPRITZ_DLNA_CACHE = CACHE;
let saved = null;
function seed(loc) {
  try { saved = fs.readFileSync(CACHE, 'utf8'); } catch (e) { saved = null; }
  fs.writeFileSync(CACHE, JSON.stringify([{ location: loc, host: new URL(loc).hostname, name: 'Fake DLNA Renderer' }]));
}
function restore() { try { if (saved === null) fs.unlinkSync(CACHE); else fs.writeFileSync(CACHE, saved); } catch (e) {} }
function ready(dlna, loc) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('fake never registered')), 12000);
    dlna.on('devices', (l) => { if (l.some((d) => d.location === loc)) { clearTimeout(t); resolve(); } });
    dlna.startDiscovery();
  });
}
const MEDIA = { url: 'http://127.0.0.1:1/x.mkv', title: 't', contentType: 'video/x-matroska', duration: 600 };
const load = (dlna, loc) => new Promise((resolve) => dlna.load(loc, MEDIA, (e) => resolve(e)));

test('a load that fails after the cast was stopped raises no error', async (t) => {
  const r = await fakeRenderer({ behaviour: 'wedged' });
  if (!r.location) return t.skip('no LAN address on this machine');
  seed(r.location);
  const dlna = require('../src/main/dlna.js')();
  const errors = []; dlna.on('error', (e) => errors.push(e.message));
  try {
    await ready(dlna, r.location);
    const done = load(dlna, r.location);
    dlna.stop(); // the user stopped while the TV was still being asked
    assert.ok(await done instanceof Error, 'the load itself still reports its failure to its caller');
    await new Promise((res) => setTimeout(res, 200));
    assert.deepEqual(errors, [], 'a stopped cast reported "' + errors[0] + '"');
  } finally { dlna.teardown(); r.srv.close(); restore(); }
});

test('of two loads to the same TV only the newer one reports its failure', async (t) => {
  const r = await fakeRenderer({ behaviour: 'wedged' });
  if (!r.location) return t.skip('no LAN address on this machine');
  seed(r.location);
  const dlna = require('../src/main/dlna.js')();
  const errors = []; dlna.on('error', (e) => errors.push(e.message));
  try {
    await ready(dlna, r.location);
    const first = load(dlna, r.location);
    const second = load(dlna, r.location);
    await Promise.all([first, second]);
    await new Promise((res) => setTimeout(res, 200));
    assert.equal(errors.length, 1, 'errors: ' + JSON.stringify(errors));
  } finally { dlna.teardown(); r.srv.close(); restore(); }
});
