'use strict';

// Sweep 2026-12-14 (SWEEP-partial-output-2026-12-14.md, item 1): a SOAP reply whose connection drops
// after the headers never reached its callback. httpReq listened for the response's 'end' and the
// request's 'error'/timeout only; an aborted response emits neither, and the socket timeout went with
// the destroyed socket. In startDlnaPoll `busy` is reset only when both requests have answered, so one
// such reply stopped the poll for the rest of the cast: frozen scrubber, no STOPPED, no "Lost contact".

const { test } = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fakeRenderer } = require('./fake-devices');

const CACHE = path.join(os.tmpdir(), 'spritz-test-cache-soap-cut-off.json');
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
const within = (ms, fn) => new Promise((resolve) => {
  let calls = 0;
  const t = setTimeout(() => resolve({ calls, timedOut: true }), ms);
  fn((...a) => { calls++; clearTimeout(t); setTimeout(() => resolve({ calls, args: a, timedOut: false }), 300); });
});

for (const action of ['GetPositionInfo', 'GetTransportInfo']) {
  test(`a ${action} reply cut off after its headers still answers (with nothing), once`, async (t) => {
    const r = await fakeRenderer({ behaviour: 'ok', cutOff: [action] });
    if (!r.location) return t.skip('no LAN address on this machine');
    seed(r.location);
    const dlna = require('../src/main/dlna.js')();
    try {
      await withDevice(dlna, r.location, () => new Promise((res, rej) => dlna.load(r.location, MEDIA, (e) => (e ? rej(e) : res()))));
      const ask = action === 'GetPositionInfo' ? (cb) => dlna.position(cb) : (cb) => dlna.transportState(cb);
      const out = await within(5000, ask);
      assert.strictEqual(out.timedOut, false, 'the callback never ran: the poll would stay busy for the rest of the cast');
      assert.strictEqual(out.calls, 1, 'called back exactly once');
      assert.strictEqual(out.args[0], null, 'a cut-off reply is no answer');
    } finally { dlna.teardown(); r.srv.close(); restore(); }
  });
}

test('a Play reply cut off after its headers still finishes the load', async (t) => {
  const r = await fakeRenderer({ behaviour: 'ok', cutOff: ['SetAVTransportURI'] });
  if (!r.location) return t.skip('no LAN address on this machine');
  seed(r.location);
  const dlna = require('../src/main/dlna.js')();
  dlna.on('error', () => {});
  try {
    const out = await withDevice(dlna, r.location, () => within(5000, (cb) => dlna.load(r.location, MEDIA, cb)));
    assert.strictEqual(out.timedOut, false, 'the cast would sit on "connecting" forever');
    assert.strictEqual(out.calls, 1);
    assert.ok(out.args[0] instanceof Error, 'reported as a failure');
  } finally { dlna.teardown(); r.srv.close(); restore(); }
});
