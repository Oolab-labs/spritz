'use strict';
// People a torrent should have found and did not (necronehru's #42 and #43): those an HTTP tracker lists one by one, and
// those the DHT is asked about on a computer that puts IPv6 addresses first. Everything here stays on this computer.
const { test } = require('node:test'), assert = require('node:assert/strict'), http = require('http'), net = require('net'), dgram = require('dgram'), dns = require('dns');
const fs = require('fs'), os = require('os'), path = require('path');
const { loadWebTorrent, repaired, install } = require('../src/main/tracker-replies');

const bytes = (s) => new Uint8Array(Buffer.from(s, 'latin1'));
const listening = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));

// First in this file, before anything else here has put the repair in. HTTP:// in capitals is a tracker address too.
test('Spritz itself: a magnet link whose tracker lists people one by one reaches them, and IPv4 comes first', async (t) => {
  const { default: bencode } = await import('bencode'), Module = require('module');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'peers-')), load = Module._load, before = dns.getDefaultResultOrder();
  Module._load = function (n, ...a) { return n === 'electron' ? { app: { getPath: () => temp } } : load.call(this, n, ...a); };
  let reached; const dialled = new Promise((r) => { reached = r; });
  const person = net.createServer((s) => { s.on('error', () => {}); s.destroy(); reached(true); }), personPort = await listening(person);
  const tracker = http.createServer((q, s) => s.end(Buffer.from(bencode.encode({ interval: 1800, peers: [{ ip: '127.0.0.1', port: personPort }] })))), port = await listening(tracker);
  dns.setDefaultResultOrder('verbatim');
  const torrent = require('../src/main/torrent')(() => {}, { loadWebTorrent: async () => {
    const { default: WT } = await loadWebTorrent(); // Spritz's own loader; then no DHT and no public trackers, to stay on this computer
    return { default: class extends WT { constructor(o) { super({ ...o, dht: false, lsd: false, natUpnp: false, natPmp: false, tracker: {} }); } } };
  } });
  let timer;
  try {
    torrent.add('magnet:?xt=urn:btih:' + 'a'.repeat(40) + '&tr=' + encodeURIComponent('HTTP://127.0.0.1:' + port + '/announce'));
    assert.equal(await Promise.race([dialled, new Promise((r) => { timer = setTimeout(r, 8000, false); })]), true, 'the person on the list was dialled');
    assert.equal(dns.getDefaultResultOrder(), 'ipv4first');
  } finally {
    clearTimeout(timer); Module._load = load; dns.setDefaultResultOrder(before); torrent.teardown(); person.close(); tracker.close(); tracker.closeAllConnections();
    t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  }
});

test('an address list is put right; an entry that cannot be dialled is left out and the ones after it stay', () => {
  const peers = [{ ip: bytes('10.1.2.3'), port: 1 }, { port: 2 }, { ip: 7, port: 3 }, { ip: {}, port: 4 }, null, 5, { ip: bytes('evil.example'), port: 6 },
    { ip: bytes('10.1.2.4\n'), port: 7 }, { ip: bytes('10.1.2.5'), port: 0 }, { ip: bytes('10.1.2.5'), port: 70000 }, { ip: bytes('10.1.2.5') },
    { ip: '10.1.2.6', port: 8 }, { ip: bytes('2001:db8::1'), port: 9 }, { ip: bytes('[2001:db8::2]'), port: 10 }];
  const want = ['10.1.2.3:1', '10.1.2.6:8', '[2001:db8::1]:9', '[2001:db8::2]:10'];
  const r = repaired({ interval: 5, peers, peers6: peers, 'tracker id': bytes('a\xffb') });
  assert.deepEqual(r.peers.map((p) => p.ip + ':' + p.port), want);
  assert.deepEqual(r.peers6.map((p) => p.ip + ':' + p.port), want);
  assert.equal(r['tracker id'], 'a\xffb'); assert.equal(r.interval, 5);
});

test('the packed kind of list, and an answer with no list, are not touched', () => {
  const packed = bytes('\x0a\x01\x02\x03\x1a\xe1');
  assert.equal(repaired({ peers: packed }).peers, packed);
  assert.deepEqual(repaired({ interval: 5 }), { interval: 5 });
});

test('through the real library: every address arrives, and the tracker gets its id back', async () => {
  const { Client } = await import('bittorrent-tracker'), { default: bencode } = await import('bencode');
  install(Client); install(Client); // a second time changes nothing
  const asked = [], answers = [
    { interval: 1800, 'tracker id': 'id \xe9', peers: [{ ip: '10.1.2.3', port: 1111 }, { port: 5 }, { ip: '10.1.2.4', port: 2222 }], peers6: [{ ip: '2001:db8::1', port: 3333 }] },
    { interval: 1800, peers: Buffer.from([10, 1, 2, 5, 0x11, 0x5c]) }, // packed: 10.1.2.5:4444
  ];
  const tracker = http.createServer((q, s) => { asked.push(q.url); s.end(Buffer.from(bencode.encode(answers[Math.min(asked.length, 2) - 1]))); });
  const port = await listening(tracker), found = [];
  const client = new Client({ infoHash: Buffer.alloc(20, 1), peerId: Buffer.alloc(20, 2), port: 6881, announce: ['http://127.0.0.1:' + port + '/announce'] });
  try {
    client.on('error', () => {}); client.on('peer', (p) => found.push(p));
    const next = () => new Promise((r) => client.once('update', () => setImmediate(r)));
    let got = next(); client.start(); await got;
    got = next(); client.update(); await got;
    assert.deepEqual(found, ['10.1.2.3:1111', '10.1.2.4:2222', '[2001:db8::1]:3333', '10.1.2.5:4444']);
    assert.match(asked[1], /[?&]trackerid=id(%20|\+)(%E9|%C3%A9)(&|$)/, asked[1]);
  } finally { client.destroy(); tracker.close(); }
});

test('the DHT\'s opening question arrives where IPv6 addresses come first', async (t) => {
  const { default: WT } = await import('webtorrent'), lookup = dns.lookup, before = dns.getDefaultResultOrder();
  const node = dgram.createSocket('udp4'), port = await new Promise((r) => node.bind(0, '127.0.0.1', () => r(node.address().port)));
  // A name with both kinds of address, IPv6 first, answered the way the computer would for the order in force.
  t.mock.method(dns, 'lookup', (host, o, cb) => {
    if (typeof o === 'function') { cb = o; o = {}; }
    if (host !== 'both.test') return lookup(host, o, cb);
    const v4 = { address: '127.0.0.1', family: 4 }, v6 = { address: '::1', family: 6 }, all = dns.getDefaultResultOrder() === 'ipv4first' ? [v4, v6] : [v6, v4];
    process.nextTick(() => (o && o.all ? cb(null, all) : cb(null, all[0].address, all[0].family)));
  });
  const asks = async () => {
    const client = new WT({ dht: { bootstrap: ['both.test:' + port] }, lsd: false, utp: false, tracker: false, natUpnp: false, natPmp: false });
    client.on('error', () => {});
    let timer, heard; const got = new Promise((r) => { heard = () => r(true); node.once('message', heard); timer = setTimeout(r, 1500, false); });
    try { return await got; } finally { clearTimeout(timer); node.removeListener('message', heard); await new Promise((r) => client.destroy(r)); }
  };
  try {
    dns.setDefaultResultOrder('verbatim'); assert.equal(await asks(), false, 'the fault: the question is lost');
    dns.setDefaultResultOrder('ipv4first'); assert.equal(await asks(), true);
  } finally { dns.setDefaultResultOrder(before); node.close(); }
});

test('Spritz loads torrents through that loader, and there is one tracker library to repair', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/main/torrent.js'), 'utf8');
  assert.match(src, /const loadWebTorrent = opts\.loadWebTorrent \|\| trackerReplies\.loadWebTorrent;/);
  const { packages } = require('../package-lock.json'), copies = Object.keys(packages).filter((k) => k.endsWith('node_modules/bittorrent-tracker'));
  assert.deepEqual(copies, ['node_modules/bittorrent-tracker']);
  assert.equal(packages[copies[0]].version, '11.2.3', 'a new version: check whether the repair is still needed');
});
