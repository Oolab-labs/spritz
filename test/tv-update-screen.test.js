'use strict';
// "Update Spritz Receiver on this TV" (mockup next-ui `tvupdate`). A Mac that speaks a newer protocol than this TV
// left it on "Connecting to …" forever: every message failed the version check and was dropped without a word. The
// Mac's discovery reply already says its protocol, so the TV can tell before it opens a socket; a message from a
// newer protocol is caught too.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const V = require('../webos-receiver/refusal');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

test('only a newer protocol asks for an update', () => {
  assert.equal(V.newerProtocol(2, 1), true);
  assert.equal(V.newerProtocol(1, 1), false);
  assert.equal(V.newerProtocol(0, 1), false);
  assert.equal(V.newerProtocol(undefined, 1), false, 'a reply without one is today’s Mac');
  assert.equal(V.newerProtocol('2', 1), false);
});

test('the words name the Mac and the Mac’s own link', () => {
  assert.deepEqual(V.tvUpdate('Studio Mac'), {
    h1: 'Update Spritz Receiver on this TV',
    lede: 'Spritz on Studio Mac is newer than this TV’s receiver. Install the receiver from the same release: in Spritz, Devices, Show the TV installer in Finder.',
    conn: 'Studio Mac · newer Spritz', eyebrow: 'Almost there', tone: 'wait' });
  assert.equal(V.tvUpdate('').conn, 'Spritz · newer Spritz');
});

test('the TV notes the protocol from the reply, checks it before connecting, and catches a newer message', () => {
  assert.match(html, /noteBeacon\(ip, j\);/);
  const c = html.slice(html.indexOf('function connect() {'), html.indexOf('sock.onopen'));
  assert.match(c, /if \(beaconNewer\(h\)\) return showTvUpdate\(h\);/);
  assert.match(html, /if \(m && typeof m\.v === 'number' && V_NEWER\(m\.v\)\) \{ showTvUpdate\(h\); try \{ sock\.close\(\); \} catch \(e\) \{\} return; \}/);
  assert.match(html, /refusalView = SpritzRefusal\.tvUpdate\(/);
  assert.match(html, /el\('eyebrow'\)\.textContent = rv && rv\.eyebrow \? rv\.eyebrow :/);
});
