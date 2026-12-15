'use strict';

// DLNA discovery must not re-download the same description XML over and over.
//
// The periodic search() multicasts ssdp:all every 30 s, and every UPnP device on the LAN answers it
// (router, Hue bridge, printer, NAS), usually several times per probe, each reply carrying the same
// LOCATION. fetchDevice() only skipped LOCATIONs already in `devices`, which holds confirmed
// renderers, so every reply from a non-renderer started a fresh HTTP GET + XML scan on the main
// process, for the whole session. Duplicate replies about the real TV that arrived while its first
// fetch was still in flight each started their own fetch too (and each did a saveCache + emit).
//
// The SSDP socket is replaced by a fake so the test can deliver replies directly; the description
// servers are real HTTP servers on the LAN address (dlna.js refuses loopback LOCATIONs).

const { test } = require('node:test');
const assert = require('assert');
const http = require('http');
const os = require('os');
const path = require('path');
const dgram = require('dgram');
const EventEmitter = require('events');

// Per-file cache path, so this file never shares a cache with the other DLNA suites.
process.env.SPRITZ_DLNA_CACHE = path.join(os.tmpdir(), 'spritz-test-cache-dedupe-' + process.pid + '.json');

function lanAddr() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.internal || (a.family !== 'IPv4' && a.family !== 4)) continue;
      if (/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(a.address)) return a.address;
    }
  }
  return null;
}

// A description server that counts GETs. delayMs holds the reply so duplicates can arrive mid-fetch.
function descServer(body, delayMs = 0) {
  let gets = 0;
  const srv = http.createServer((req, res) => {
    gets++;
    setTimeout(() => { res.writeHead(200, { 'Content-Type': 'text/xml' }); res.end(body(srv.address().port)); }, delayMs);
  });
  return new Promise((resolve) => srv.listen(0, lanAddr(), () =>
    resolve({ srv, gets: () => gets, location: 'http://' + lanAddr() + ':' + srv.address().port + '/desc.xml' })));
}
const ROUTER = () => '<?xml version="1.0"?><root><device><friendlyName>Home Router</friendlyName><serviceList><service>'
  + '<serviceType>urn:schemas-upnp-org:service:WANIPConnection:1</serviceType><controlURL>/wan</controlURL>'
  + '</service></serviceList></device></root>';
const TV = (port) => `<?xml version="1.0"?><root><URLBase>http://${lanAddr()}:${port}</URLBase><device>`
  + '<friendlyName>Fake TV</friendlyName><serviceList><service>'
  + '<serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>/ctrl</controlURL>'
  + '</service></serviceList></device></root>';

// Swap the SSDP socket for one the test can feed replies into.
function fakeSsdp() {
  const real = dgram.createSocket;
  let sock = null;
  dgram.createSocket = () => {
    sock = new EventEmitter();
    sock.bind = (cb) => cb && setImmediate(cb);
    sock.send = () => {};
    sock.setBroadcast = () => {};
    sock.close = () => {};
    return sock;
  };
  return {
    reply: (location) => sock.emit('message', Buffer.from('HTTP/1.1 200 OK\r\nLOCATION: ' + location + '\r\n\r\n'), { address: '1.2.3.4' }),
    restore: () => { dgram.createSocket = real; },
  };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('a non-renderer is fetched once, not once per SSDP reply', async (t) => {
  if (!lanAddr()) return t.skip('no LAN address on this machine');
  const router = await descServer(ROUTER);
  const ssdp = fakeSsdp();
  const dlna = require('../src/main/dlna.js')();
  try {
    dlna.startDiscovery();
    ssdp.reply(router.location);
    await wait(300); // first fetch completes: "not a MediaRenderer"
    for (let i = 0; i < 5; i++) ssdp.reply(router.location); // later probes, same device
    await wait(300);
    assert.strictEqual(router.gets(), 1, 'the router description was re-downloaded for every SSDP reply');
  } finally { dlna.teardown(); ssdp.restore(); router.srv.close(); }
});

test('duplicate replies while a fetch is in flight do not start more fetches', async (t) => {
  if (!lanAddr()) return t.skip('no LAN address on this machine');
  const tv = await descServer(TV, 250);
  const ssdp = fakeSsdp();
  const dlna = require('../src/main/dlna.js')();
  let emits = 0;
  dlna.on('devices', (l) => { if (l.length) emits++; });
  try {
    dlna.startDiscovery();
    for (let i = 0; i < 4; i++) ssdp.reply(tv.location); // one probe, several identical replies
    await wait(600);
    assert.strictEqual(tv.gets(), 1, 'each duplicate reply started its own description fetch');
    assert.strictEqual(emits, 1, 'the renderer must still be registered exactly once');
  } finally { dlna.teardown(); ssdp.restore(); tv.srv.close(); }
});

test('a non-renderer is re-checked once its memory expires', async (t) => {
  if (!lanAddr()) return t.skip('no LAN address on this machine');
  const router = await descServer(ROUTER);
  const ssdp = fakeSsdp();
  const dlna = require('../src/main/dlna.js')();
  const realNow = Date.now;
  let offset = 0;
  t.mock.method(Date, 'now', () => realNow() + offset); // restored automatically when the test ends
  try {
    dlna.startDiscovery();
    ssdp.reply(router.location);
    await wait(300);
    offset = 11 * 60 * 1000; // past the 10 min window: a device can change what it is (firmware, DHCP reuse)
    ssdp.reply(router.location);
    await wait(300);
    assert.strictEqual(router.gets(), 2, 'a stale non-renderer verdict must not hide a LOCATION forever');
  } finally { dlna.teardown(); ssdp.restore(); router.srv.close(); }
});

// The LG gives its DLNA service a new port each time it is switched on. Every renderer reports a
// permanent <UDN>, but devices were filed by LOCATION alone, so each power cycle while Spritz was
// open added another row for the same TV; only the newest one worked.
const TV_UDN = (udn) => (port) => `<?xml version="1.0"?><root><URLBase>http://${lanAddr()}:${port}</URLBase><device>`
  + `<UDN>${udn}</UDN><friendlyName>Fake TV</friendlyName><serviceList><service>`
  + '<serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>/ctrl</controlURL>'
  + '</service></serviceList></device></root>';

test('a TV that comes back on a new port is one row, at its new address', async (t) => {
  if (!lanAddr()) return t.skip('no LAN address on this machine');
  const before = await descServer(TV_UDN('uuid:same-tv'));
  const after = await descServer(TV_UDN('uuid:same-tv'));
  const ssdp = fakeSsdp();
  const dlna = require('../src/main/dlna.js')();
  let last = [];
  dlna.on('devices', (l) => { last = l; });
  try {
    dlna.startDiscovery();
    ssdp.reply(before.location);
    await wait(300);
    ssdp.reply(after.location); // switched off and on: same UDN, new port
    await wait(300);
    assert.deepStrictEqual(last.map((d) => d.location), [after.location], 'the same TV must be listed once, at its current address');
  } finally { dlna.teardown(); ssdp.restore(); before.srv.close(); after.srv.close(); }
});

test('two different TVs are still two rows', async (t) => {
  if (!lanAddr()) return t.skip('no LAN address on this machine');
  const a = await descServer(TV_UDN('uuid:tv-a'));
  const b = await descServer(TV_UDN('uuid:tv-b'));
  const ssdp = fakeSsdp();
  const dlna = require('../src/main/dlna.js')();
  let last = [];
  dlna.on('devices', (l) => { last = l; });
  try {
    dlna.startDiscovery();
    ssdp.reply(a.location); ssdp.reply(b.location);
    await wait(400);
    assert.strictEqual(last.length, 2);
  } finally { dlna.teardown(); ssdp.restore(); a.srv.close(); b.srv.close(); }
});
