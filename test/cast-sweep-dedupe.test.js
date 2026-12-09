'use strict';
// The eureka /24 sweep must probe each address once and never probe the Mac itself. A MacBook on
// Wi-Fi docked to Ethernet on the same router has two NICs on one /24; the sweep expanded each
// interface's subnet separately, excluding only that interface's own address, so every sweep
// (once a minute, for the life of the app) probed the /24 twice and probed the Mac's other IP.
// A manual TV address inside the swept subnet was probed a further time.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { EventEmitter } = require('events');
const { createRequire } = require('module');

// Same sandbox as cast-eureka-audio-only.test.js, with two NICs on the same /24.
function fixture(ifaces) {
  const filename = path.join(process.env.SPRITZ_TEST_APP_ROOT || path.join(__dirname, '..'), 'src/main/cast.js');
  const localRequire = createRequire(filename), requests = [];
  const socket = () => { const s = new EventEmitter(); s.bind = (...a) => a.at(-1)(); s.send = () => {}; s.setBroadcast = () => {}; s.close = s.destroy = () => {}; s.query = () => {}; return s; };
  const get = (...args) => { const req = new EventEmitter(); req.options = args[0]; req.callback = args.at(-1); req.destroy = () => { req.destroyed = true; }; requests.push(req); return req; };
  const ctx = { module: { exports: {} }, Buffer, URL, process: { env: {} }, console,
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    require: n => n === 'http' ? { get, request: get } : n === 'dgram' ? { createSocket: socket }
      : n === 'multicast-dns' ? () => socket()
        : n === 'os' ? { networkInterfaces: () => ifaces, homedir: () => '/missing', release: () => '27' }
          : n === 'fs' ? { readFileSync: () => { throw Error('missing'); }, writeFileSync() {} } : localRequire(n) };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), ctx, { filename });
  return { api: ctx.module.exports(), requests };
}

// Fail every eureka request (no TV anywhere) until the sweep has walked its whole list.
function sweptHosts(ifaces, manual) {
  const f = fixture(ifaces);
  if (manual) f.api.setManualHosts(manual);
  f.api.startDiscovery();
  for (let i = 0; i < f.requests.length && i < 5000; i++) f.requests[i].emit('error', Object.assign(new Error('unreachable'), { code: 'EHOSTUNREACH' }));
  const hosts = f.requests.map(r => r.options.host);
  f.api.teardown();
  return hosts;
}

const wifiPlusEthernet = {
  en0: [{ family: 'IPv4', address: '192.168.50.2' }],
  en7: [{ family: 'IPv4', address: '192.168.50.3' }],
};

test('two NICs on the same /24: each address is probed once per sweep', () => {
  const hosts = sweptHosts(wifiPlusEthernet, '192.168.50.40');
  const dupes = [...new Set(hosts.filter((h, i) => hosts.indexOf(h) !== i))];
  assert.deepEqual(dupes, [], 'no address may be probed twice in one sweep');
  assert.equal(hosts.length, 252, '254 addresses minus the Mac\'s two own IPs');
  assert.equal(hosts[0], '192.168.50.40', 'manual addresses still go first');
});

test('two NICs on the same /24: neither of the Mac\'s own addresses is probed', () => {
  const hosts = sweptHosts(wifiPlusEthernet);
  assert.ok(!hosts.includes('192.168.50.2'), 'en0\'s own address must not be probed');
  assert.ok(!hosts.includes('192.168.50.3'), 'en7\'s own address must not be probed');
});

test('two NICs on different subnets still sweep both', () => {
  const hosts = sweptHosts({ en0: [{ family: 'IPv4', address: '192.168.50.2' }], en7: [{ family: 'IPv4', address: '10.0.0.5' }] });
  assert.equal(hosts.length, 506);
  assert.ok(hosts.includes('10.0.0.1') && hosts.includes('192.168.50.254'));
});
