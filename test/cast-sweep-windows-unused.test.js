'use strict';
// On Windows a connection to an address nobody has just never opens, and each one held a place in the search for 8 s:
// a Chromecast at .67 took 32 s to be listed (measured 2026-12-30), one at .250 would take two minutes. cast.js runs
// here on a pretend network and a pretend clock, as in cast-sweep-dedupe.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { EventEmitter } = require('events');
const { createRequire } = require('module');

// tv: { host, opens: ms until its connection opens, answers: ms after that until it replies }
function search(tv, { platform = 'win32', until = 150000 } = {}) {
  const filename = path.join(__dirname, '../src/main/cast.js'), localRequire = createRequire(filename), timers = [];
  let now = 0, open = 0, most = 0, found = null;
  const later = (fn, ms, every) => { const t = { fn, at: now + ms, every }; timers.push(t); return t; }, clear = (t) => { if (t) t.dead = true; };
  const socket = () => { const s = new EventEmitter(); s.bind = (...a) => a.at(-1)(); s.send = s.setBroadcast = s.setMulticastInterface = s.close = s.destroy = s.query = () => {}; return s; };
  const get = (options, cb) => {
    const req = new EventEmitter(), s = new EventEmitter(); let gone = false; s.connecting = true; most = Math.max(most, ++open);
    const end = () => { if (!gone) { gone = true; open--; clear(silent); } };
    const silent = later(() => { if (!gone) req.emit('timeout'); }, options.timeout);
    req.destroy = end;
    later(() => { if (!gone) req.emit('socket', s); }, 0);
    if (options.host === tv.host) later(() => {
      if (gone) return; s.connecting = false; s.emit('connect');
      later(() => { if (gone) return; const res = new EventEmitter(); res.destroy = () => {}; end(); cb(res); res.emit('data', JSON.stringify({ name: 'TV', device_info: {} })); res.emit('end'); }, tv.answers);
    }, tv.opens);
    return req;
  };
  const card = platform === 'win32' ? 'Wi-Fi' : 'en0';
  const ctx = { module: { exports: {} }, Buffer, URL, process: { env: {} }, console, Date: { now: () => now },
    setTimeout: (f, ms) => later(f, ms), clearTimeout: clear, setInterval: (f, ms) => later(f, ms, ms), clearInterval: clear,
    require: (n) => n === 'http' ? { get, request: get } : n === 'dgram' ? { createSocket: socket } : n === 'multicast-dns' ? () => socket()
      : n === 'os' ? { networkInterfaces: () => ({ [card]: [{ family: 'IPv4', address: '192.168.50.2', netmask: '255.255.255.0', mac: '3c:22:fb:00:00:01', internal: false }] }), homedir: () => '/missing', release: () => '10' } : localRequire(n) };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), ctx, { filename });
  const cast = ctx.module.exports({ platform });
  cast.on('devices', (d) => { if (d.length && found === null) found = now; });
  cast.startDiscovery();
  for (; now < until && found === null; now += 50) for (const t of timers.slice()) if (!t.dead && t.at <= now) { if (t.every) t.at += t.every; else t.dead = true; t.fn(); }
  cast.teardown();
  return { found, most };
}

test('Windows: a TV anywhere on the network is listed within a quarter of a minute', () => {
  for (const n of [67, 254]) { const { found } = search({ host: '192.168.50.' + n, opens: 20, answers: 100 }); assert.ok(found !== null && found < 15000, '.' + n + ' after ' + found + ' ms'); }
});

test('Windows: a TV that opens the connection at once and answers after 4.4 s is still waited for', () => {
  const { found } = search({ host: '192.168.50.9', opens: 20, answers: 4400 });
  assert.ok(found >= 4400 && found < 6000, 'after ' + found + ' ms');
});

test('Windows: a TV whose connection takes 5 s to open is found by the next look', () => {
  const { found } = search({ host: '192.168.50.9', opens: 5000, answers: 100 });
  assert.ok(found !== null && found < 30000, 'after ' + found + ' ms');
});

test('the Mac asks as many addresses at a time as before', () => {
  assert.equal(search({ host: '192.168.50.9', opens: 5000, answers: 100 }, { platform: 'darwin', until: 9000 }).most, 16);
});
