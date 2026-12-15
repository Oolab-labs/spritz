'use strict';
// "Spritz can't take another TV right now" (mockup next-ui `full`). The Mac refuses a connection past its limit with
// an HTTP 503 on the WebSocket handshake, which a browser does not show to the page: the TV looped on
// "Reconnecting…", the same as a Mac that is off. The discovery reply, which the TV reads before every attempt, now
// says `full: true` while the Mac is at its limit, and the TV says so and keeps trying.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { EventEmitter } = require('events');
const createHub = require('../src/main/receiver-hub');
const V = require('../webos-receiver/refusal');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

function socket() {
  const s = new EventEmitter(); s.writableLength = 0; s.writes = []; s.remoteAddress = '127.0.0.1';
  s.setNoDelay = () => {}; s.write = (d) => { s.writes.push(d); return true; };
  s.destroy = () => { s.destroyed = true; }; s.end = s.destroy;
  return s;
}

test('the hub says when it is full', () => {
  const hub = createHub({ maxConnections: 1 });
  try {
    const req = { url: hub.PATH, headers: { upgrade: 'websocket', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==' } };
    assert.equal(hub.isFull(), false);
    hub.handleUpgrade(req, socket());
    assert.equal(hub.isFull(), true);
  } finally { hub.teardown(); }
});

test('the discovery reply carries it only while full', () => {
  const svc = read('src/main/receiver-service.js');
  assert.match(svc, /\.\.\.\(hub && hub\.isFull\(\) \? \{ full: true \} : \{\}\)/);
});

test('the words, and the TV checks before connecting', () => {
  assert.deepEqual(V.macFull('Studio Mac'), {
    h1: 'Spritz can’t take another TV right now',
    lede: 'Studio Mac has as many TVs and devices connected as it can take. Close Spritz Receiver on a TV you aren’t using and this one connects by itself.',
    conn: 'Studio Mac · full', eyebrow: 'Not connected', tone: 'wait', sweep: true });
  assert.equal(V.macFull('').conn, 'Spritz · full');
  const html = read('webos-receiver/index.html');
  assert.match(html, /beacons\[ip\] = \{ protocol: j\.protocol, full: j\.full === true,/);
  const c = html.slice(html.indexOf('function connect() {'), html.indexOf('sock.onopen'));
  assert.match(c, /if \(beaconFull\(h\)\) return showMacFull\(h\);/);
  assert.match(html, /if \(rv && rv\.sweep\) el\('home'\)\.className = 'waiting';/);
});
