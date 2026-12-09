'use strict';

// A DLNA load that is stopped while it is still in flight must not leave the TV playing.
//
// dlna.load() is three SOAP round trips (Stop, SetAVTransportURI, Play) to a TV that can take
// seconds to answer each. If the user presses Stop (dlna:stop -> resumeLocalFromDlna -> dlna.stop())
// during that window, stop() sends its Stop to the TV and clears `current` — and then the load's
// own SetAVTransportURI + Play arrive afterwards and start the film. PR #142 made main ignore the
// late callback, so the Mac resumes locally, but nothing ever stops the TV: the film plays on both
// screens, and the Stop button can no longer reach the TV because `current` is already null.

const { test } = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fakeRenderer } = require('./fake-devices');

// Per-file cache path — see the note in cast-dlna.test.js. Must be set before dlna.js loads.
const CACHE = path.join(os.tmpdir(), 'spritz-test-cache-play-after-stop.json');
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
const MEDIA = { url: 'http://127.0.0.1:1/x.mp4', title: 't', contentType: 'video/mp4', duration: 1 };
const settle = (ms) => new Promise((r) => setTimeout(r, ms));

test('a load stopped mid-flight stops the TV once its late Play lands', async (t) => {
  const r = await fakeRenderer({ behaviour: 'ok' });
  if (!r.location) return t.skip('no LAN address on this machine');
  seed(r.location);
  const dlna = require('../src/main/dlna.js')();
  try {
    await withDevice(dlna, r.location, () => new Promise((resolve) => {
      dlna.load(r.location, MEDIA, () => resolve());
      dlna.stop(); // the user pressed Stop before any SOAP reply came back
    }));
    await settle(300); // let any trailing SOAP land on the fake
    const calls = r.calls();
    assert.ok(calls.lastIndexOf('Play') > -1, 'the load\'s Play did reach the TV (precondition)');
    assert.strictEqual(r.state(), 'STOPPED',
      'the TV must not be left playing a load that was stopped (calls: ' + calls.join(',') + ')');
    assert.ok(calls.lastIndexOf('Stop') > calls.lastIndexOf('Play'), 'a Stop must follow the late Play');
  } finally { dlna.teardown(); r.srv.close(); restore(); }
});

test('re-picking the same TV is not stopped by the superseded load', async (t) => {
  // The guard must not over-reach: stop, then cast to the same TV again. The first load's late Play
  // finishing must not send a Stop that kills the second, wanted, cast.
  const r = await fakeRenderer({ behaviour: 'ok' });
  if (!r.location) return t.skip('no LAN address on this machine');
  seed(r.location);
  const dlna = require('../src/main/dlna.js')();
  try {
    await withDevice(dlna, r.location, () => new Promise((resolve) => {
      let n = 0; const both = () => { if (++n === 2) resolve(); };
      dlna.load(r.location, MEDIA, both);
      dlna.stop();
      dlna.load(r.location, MEDIA, both);
    }));
    await settle(300);
    assert.strictEqual(r.state(), 'PLAYING', 'the second cast must still be playing (calls: ' + r.calls().join(',') + ')');
  } finally { dlna.teardown(); r.srv.close(); restore(); }
});
