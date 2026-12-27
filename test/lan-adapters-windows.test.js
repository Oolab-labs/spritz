'use strict';
// Which of this computer's network adapters is the home network (src/main/lan-hosts.js).
//
// macOS names its network cards en0, en1; the sweeps that find TVs and the address TVs are told to fetch
// from both picked "physical" adapters by that name. Windows names adapters for people, in the user's
// language: on Wi-Fi nothing matched, so no TV was found, and "Ethernet 2" (a VPN, VirtualBox) was
// taken before "Ethernet". These are the interface tables Windows gives (os.networkInterfaces(), as
// Node prints them there), with the platform passed in so that they are judged the same on any machine.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { lanSubnets, lanAddress, addressFacing, urlFacing, windowsAdapters } = require('../src/main/lan-hosts');

const v4 = (address, mac, netmask = '255.255.255.0') => ({ address, netmask, family: 'IPv4', mac, internal: false, cidr: address + '/24' });
const v6 = (mac) => ({ address: 'fe80::a1b2:c3d4:e5f6:1234', netmask: 'ffff:ffff:ffff:ffff::', family: 'IPv6', mac, internal: false, cidr: 'fe80::a1b2:c3d4:e5f6:1234/64', scopeid: 12 });
const LOOPBACK = { 'Loopback Pseudo-Interface 1': [
  { address: '::1', netmask: 'ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', family: 'IPv6', mac: '00:00:00:00:00:00', internal: true, cidr: '::1/128', scopeid: 0 },
  { address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', mac: '00:00:00:00:00:00', internal: true, cidr: '127.0.0.1/8' }] };
const WIFI = { 'Wi-Fi': [v6('a8:5e:45:12:34:56'), v4('192.168.1.23', 'a8:5e:45:12:34:56')] };
const ETHERNET = { Ethernet: [v6('d8:bb:c1:0a:0b:0c'), v4('192.168.1.10', 'd8:bb:c1:0a:0b:0c')] };
// Hyper-V's own switch and WSL's: what a PC with WSL 2 or Docker Desktop has, listed before the real card.
const HYPERV = {
  'vEthernet (Default Switch)': [v4('172.22.240.1', '00:15:5d:01:02:03', '255.255.240.0')],
  'vEthernet (WSL (Hyper-V firewall))': [v4('172.29.112.1', '00:15:5d:4a:5b:6c', '255.255.240.0')] };

const win = (ifaces, peer) => ({ subnets: lanSubnets(ifaces, 'win32'), address: lanAddress(ifaces, 'win32', peer) });

test('Windows on Wi-Fi alone: the Wi-Fi adapter is the LAN (by the Mac\'s rule nothing was)', () => {
  const ifaces = { ...WIFI, ...LOOPBACK };
  assert.deepEqual(win(ifaces), { subnets: ['192.168.1.23'], address: '192.168.1.23' });
  assert.deepEqual(lanSubnets(ifaces, 'darwin'), [], 'the name rule finds no adapter in a Windows table: what the sweeps had');
});

test('Windows names in other languages are the LAN as well', () => {
  assert.deepEqual(win({ WLAN: [v4('192.168.178.20', 'a8:5e:45:12:34:56')], ...LOOPBACK }).subnets, ['192.168.178.20']);
  assert.deepEqual(win({ '以太网': [v4('10.0.0.7', 'd8:bb:c1:0a:0b:0c')], ...LOOPBACK }).subnets, ['10.0.0.7']);
  assert.deepEqual(win({ 'Беспроводная сеть': [v4('192.168.0.5', 'a8:5e:45:12:34:56')] }).address, '192.168.0.5');
  assert.deepEqual(win({ 'Local Area Connection': [v4('192.168.0.9', 'd8:bb:c1:0a:0b:0c')] }).address, '192.168.0.9');
});

test('Ethernet beside Hyper-V and WSL adapters: only Ethernet is swept, and it is the address given to a TV', () => {
  const ifaces = { ...HYPERV, ...ETHERNET, ...LOOPBACK }; // the virtual ones first, as Windows often lists them
  assert.deepEqual(win(ifaces), { subnets: ['192.168.1.10'], address: '192.168.1.10' });
});

test('a VPN tunnel up: never the tunnel, whatever it is called and wherever it is listed', () => {
  // WireGuard, Tailscale and most VPN apps (Wintun): no hardware address at all.
  const wintun = { NordLynx: [v4('10.5.0.2', '00:00:00:00:00:00', '255.255.0.0')], ...WIFI, ...LOOPBACK };
  assert.deepEqual(win(wintun), { subnets: ['192.168.1.23'], address: '192.168.1.23' });
  // A tunnel named by its owner, after the config file: nothing in the name, only the address.
  assert.deepEqual(win({ home: [v4('10.8.0.2', '00:00:00:00:00:00', '255.255.255.255')], ...WIFI }).address, '192.168.1.23');
  // OpenVPN's TAP adapter: Windows calls it "Ethernet 2", which sorted BEFORE "Ethernet" by the Mac's rule.
  const tap = { 'Ethernet 2': [v4('10.8.0.6', '00:ff:5b:3c:2d:1e', '255.255.255.252')], ...ETHERNET, ...LOOPBACK };
  assert.deepEqual(win(tap), { subnets: ['192.168.1.10'], address: '192.168.1.10' });
  // A VPN with a hardware address of its own and a name of its own: the name says it.
  assert.deepEqual(win({ 'VPN - VPN Client': [v4('192.168.30.10', '5e:9a:11:22:33:44')], ...WIFI }).subnets, ['192.168.1.23']);
  // Windows' own dial-up VPN, named by the person who set it up.
  assert.deepEqual(win({ Office: [v4('10.20.30.40', '00:00:00:00:00:00', '255.255.255.255')], ...ETHERNET }).address, '192.168.1.10');
});

test('VirtualBox and VMware host adapters are not the LAN', () => {
  const vbox = { 'VirtualBox Host-Only Network': [v4('192.168.56.1', '0a:00:27:00:00:0b')], ...WIFI, ...LOOPBACK };
  assert.deepEqual(win(vbox), { subnets: ['192.168.1.23'], address: '192.168.1.23' });
  // The same adapter under the name Windows gives it when the installer does not: only the maker shows.
  assert.deepEqual(win({ 'Ethernet 2': [v4('192.168.56.1', '0a:00:27:00:00:0b')], ...ETHERNET }).subnets, ['192.168.1.10']);
  const vmware = { 'VMware Network Adapter VMnet1': [v4('192.168.111.1', '00:50:56:c0:00:01')], 'VMware Network Adapter VMnet8': [v4('192.168.222.1', '00:50:56:c0:00:08')], ...WIFI };
  assert.deepEqual(win(vmware), { subnets: ['192.168.1.23'], address: '192.168.1.23' });
});

test('two real adapters: both are swept; a TV is told the first, or the one on its own network when the TV is known', () => {
  const sameLan = { ...ETHERNET, ...WIFI, ...LOOPBACK };
  assert.deepEqual(win(sameLan), { subnets: ['192.168.1.10', '192.168.1.23'], address: '192.168.1.10' });
  const twoLans = { ...ETHERNET, 'Wi-Fi': [v4('192.168.50.4', 'a8:5e:45:12:34:56')] };
  assert.deepEqual(win(twoLans).subnets, ['192.168.1.10', '192.168.50.4']);
  assert.equal(win(twoLans, '192.168.50.77').address, '192.168.50.4', 'the TV is on the Wi-Fi network');
  assert.equal(win(twoLans, '192.168.1.200').address, '192.168.1.10');
  assert.equal(win(twoLans, '172.16.9.9').address, '192.168.1.10', 'a TV on neither network: the first, as without one');
});

test('a PC with only "virtual" adapters still has a LAN', () => {
  // Windows inside a virtual machine: its one connection has a virtual maker's hardware address.
  assert.deepEqual(win({ Ethernet: [v4('192.168.1.77', '08:00:27:9c:11:22')], ...LOOPBACK }), { subnets: ['192.168.1.77'], address: '192.168.1.77' });
  assert.deepEqual(win({ Ethernet0: [v4('192.168.1.78', '00:0c:29:9c:11:22')] }).address, '192.168.1.78');
  assert.deepEqual(win({ Ethernet: [v4('10.1.0.4', '00:15:5d:9c:11:22')], ...LOOPBACK }).subnets, ['10.1.0.4']);
  // A PC whose network goes through a Hyper-V external switch: the LAN address is on a vEthernet adapter that
  // carries the real card's hardware address. It beats the switches that are virtual twice over.
  const external = { ...HYPERV, 'vEthernet (External)': [v4('192.168.1.31', 'd8:bb:c1:0a:0b:0c')], ...LOOPBACK };
  assert.deepEqual(win(external), { subnets: ['192.168.1.31'], address: '192.168.1.31' });
});

test('the adapter Windows makes for its mobile hotspot is swept, but is not the address given first', () => {
  const ifaces = { 'Local Area Connection* 2': [v4('192.168.137.1', 'aa:5e:45:12:34:56')], ...WIFI, ...LOOPBACK };
  assert.deepEqual(win(ifaces), { subnets: ['192.168.1.23', '192.168.137.1'], address: '192.168.1.23' });
  assert.equal(win(ifaces, '192.168.137.25').address, '192.168.137.1', 'a TV that joined the hotspot is told the hotspot address');
  assert.equal(win({ 'LAN-Verbindung* 10': [v4('192.168.137.1', 'aa:5e:45:12:34:56')], WLAN: [v4('192.168.1.23', 'a8:5e:45:12:34:56')] }).address, '192.168.1.23');
});

test('nothing but loopback, a public address or a self-assigned one: no LAN', () => {
  assert.deepEqual(win({ ...LOOPBACK }), { subnets: [], address: null });
  assert.deepEqual(win({ Ethernet: [v4('203.0.113.9', 'd8:bb:c1:0a:0b:0c')], 'Wi-Fi': [v4('169.254.20.3', 'a8:5e:45:12:34:56', '255.255.0.0')] }), { subnets: [], address: null });
  assert.deepEqual(win({}), { subnets: [], address: null });
  assert.deepEqual(win(null), { subnets: [], address: null });
});

test('windowsAdapters lists every private address with its signs, the likeliest LAN first', () => {
  const ifaces = { ...HYPERV, 'Ethernet 2': [v4('10.8.0.6', '00:ff:5b:3c:2d:1e')], ...WIFI, ...LOOPBACK };
  assert.deepEqual(windowsAdapters(ifaces).map((a) => [a.name, a.address, a.signs]), [
    ['Wi-Fi', '192.168.1.23', 0], ['Ethernet 2', '10.8.0.6', 2],
    ['vEthernet (Default Switch)', '172.22.240.1', 3], ['vEthernet (WSL (Hyper-V firewall))', '172.29.112.1', 3]]);
});

// ---- the address that faces one TV ----------------------------------------------------------------

test('addressFacing: this computer\'s address on the TV\'s own network, by each adapter\'s netmask', () => {
  const ifaces = { ...ETHERNET, 'Wi-Fi': [v4('192.168.50.4', 'a8:5e:45:12:34:56')], Big: [v4('10.40.3.2', 'd8:bb:c1:00:00:01', '255.255.0.0')], ...HYPERV, ...LOOPBACK };
  assert.equal(addressFacing('192.168.50.77', ifaces), '192.168.50.4');
  assert.equal(addressFacing('192.168.1.200', ifaces), '192.168.1.10');
  assert.equal(addressFacing('10.40.200.9', ifaces), '10.40.3.2', 'a /16 network holds it');
  assert.equal(addressFacing('10.41.0.9', ifaces), null);
  assert.equal(addressFacing('172.22.241.9', ifaces), '172.22.240.1', 'a virtual adapter counts when it is the one that shares the network');
  assert.equal(addressFacing('tv.local', ifaces), null, 'only an address can be placed');
  assert.equal(addressFacing('127.0.0.5', ifaces), null, 'never the loopback');
  // A TV with no DHCP gives itself a 169.254 address; so does the PC on that wire.
  assert.equal(addressFacing('169.254.9.9', { Ethernet: [v4('169.254.20.3', 'd8:bb:c1:0a:0b:0c', '255.255.0.0')] }), '169.254.20.3');
});

test('addressFacing: a real card before a virtual one on the same network, and never a tunnel that claims every address', () => {
  const both = { 'vEthernet (Bridge)': [v4('192.168.1.31', '00:15:5d:00:00:01')], ...ETHERNET };
  assert.equal(addressFacing('192.168.1.50', both), '192.168.1.10');
  const greedy = { Tunnel: [v4('10.8.0.2', '00:00:00:00:00:00', '0.0.0.0')], ...ETHERNET };
  assert.equal(addressFacing('192.168.77.5', greedy), null, 'a netmask of 0.0.0.0 proves nothing about sharing a network');
  assert.equal(addressFacing('192.168.1.5', { 'Wi-Fi': [{ family: 'IPv4', address: '192.168.1.23' }] }), '192.168.1.23', 'no netmask given: a /24');
});

test('urlFacing (Windows): a URL naming the wrong adapter is re-addressed to the one on the TV\'s network, and nothing else is touched', () => {
  const ifaces = { 'Ethernet 2': [v4('192.168.30.10', '00:05:9a:3c:7a:00')], ...WIFI, ...LOOPBACK }; // a VPN adapter Windows gives no telling name or maker
  const tv = '192.168.1.50';
  assert.equal(urlFacing('http://192.168.30.10:51234/mkv/abc/video.mkv', tv, ifaces, 'win32'), 'http://192.168.1.23:51234/mkv/abc/video.mkv');
  assert.equal(urlFacing('http://192.168.30.10:51234/file/t/My%20Film%20%5B4K%5D.mkv?x=1#y', tv, ifaces, 'win32'), 'http://192.168.1.23:51234/file/t/My%20Film%20%5B4K%5D.mkv?x=1#y', 'only the host changes, byte for byte');
  assert.equal(urlFacing('http://192.168.1.23:51234/sub/abc/e0.vtt', tv, ifaces, 'win32'), 'http://192.168.1.23:51234/sub/abc/e0.vtt', 'already right');
  assert.equal(urlFacing('https://cdn.example.com/film.mp4', tv, ifaces, 'win32'), 'https://cdn.example.com/film.mp4', 'not ours');
  assert.equal(urlFacing('http://192.168.1.99:8080/film.mp4', tv, ifaces, 'win32'), 'http://192.168.1.99:8080/film.mp4', 'another machine\'s address is not ours either');
  assert.equal(urlFacing('http://192.168.30.10:51234/a', '192.168.77.2', ifaces, 'win32'), 'http://192.168.30.10:51234/a', 'a TV on no network of ours: left as built');
  assert.equal(urlFacing('http://192.168.30.10:51234/a', 'tv.local', ifaces, 'win32'), 'http://192.168.30.10:51234/a');
  assert.equal(urlFacing(null, tv, ifaces, 'win32'), null);
  assert.equal(urlFacing(undefined, tv, ifaces, 'win32'), undefined);
});

test('urlFacing changes nothing on macOS', () => {
  const ifaces = { en7: [{ family: 'IPv4', address: '192.168.30.10', netmask: '255.255.255.0' }], en0: [{ family: 'IPv4', address: '192.168.1.23', netmask: '255.255.255.0' }] };
  for (const platform of ['darwin', 'linux']) {
    assert.equal(urlFacing('http://192.168.30.10:51234/mkv/abc/video.mkv', '192.168.1.50', ifaces, platform), 'http://192.168.30.10:51234/mkv/abc/video.mkv');
  }
});

// ---- macOS: exactly as before ---------------------------------------------------------------------

const MAC = {
  lo0: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
  en5: [{ family: 'IPv4', address: '192.168.2.1', internal: false }],          // Thunderbolt bridge / iPhone USB
  utun3: [{ family: 'IPv4', address: '10.8.0.2', internal: false }],           // a VPN
  bridge100: [{ family: 'IPv4', address: '192.168.64.1', internal: false }],   // a virtual machine's network
  en0: [{ family: 'IPv4', address: '192.168.1.5', internal: false }, { family: 'IPv6', address: 'fe80::1', internal: false }],
};

test('macOS: the sweeps walk the en/eth adapters in the order listed, and nothing else', () => {
  assert.deepEqual(lanSubnets(MAC, 'darwin'), ['192.168.2.1', '192.168.1.5']);
  assert.deepEqual(lanSubnets({ eth0: [{ family: 4, address: '10.0.0.9' }], wlan0: [{ family: 'IPv4', address: '192.168.1.8' }] }, 'linux'), ['10.0.0.9']);
});

test('macOS: the address given to a TV is the lowest-numbered en/eth adapter, else the first other private one', () => {
  assert.equal(lanAddress(MAC, 'darwin'), '192.168.1.5', 'en0 before en5, whatever the order listed');
  assert.equal(lanAddress(MAC, 'darwin', '192.168.2.77'), '192.168.1.5', 'the TV\'s address changes nothing on macOS');
  assert.equal(lanAddress({ utun3: MAC.utun3, bridge100: MAC.bridge100 }, 'darwin'), '10.8.0.2', 'no en/eth: the first private address of any other');
  assert.equal(lanAddress({ lo0: MAC.lo0, en0: [{ family: 'IPv4', address: '8.8.8.8', internal: false }] }, 'darwin'), null);
  assert.equal(lanAddress({ en0: [{ family: 4, address: '192.168.1.5', internal: false }] }, 'darwin'), null, 'as before: this one reads the family as Node names it');
  assert.equal(lanAddress({ eth1: [{ family: 'IPv4', address: '10.0.0.2', internal: false }], eth0: [{ family: 'IPv4', address: '10.0.0.1', internal: false }] }, 'linux'), '10.0.0.1');
});

test('left to itself, the rule is this machine\'s', () => {
  assert.deepEqual(lanSubnets(MAC), lanSubnets(MAC, process.platform));
  assert.equal(lanAddress(MAC), lanAddress(MAC, process.platform));
});

test('a PC behind a Hyper-V external switch, with a VirtualBox adapter of an ordinary name: the switch has the LAN', () => {
  const ifaces = { 'Ethernet 3': [v4('192.168.56.1', '0a:00:27:00:00:0c')], 'vEthernet (Ext)': [v4('192.168.1.5', 'd8:bb:c1:0a:0b:0c')], ...LOOPBACK };
  assert.deepEqual(win(ifaces), { subnets: ['192.168.1.5'], address: '192.168.1.5' });
});
