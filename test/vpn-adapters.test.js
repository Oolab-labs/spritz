'use strict';
// "Only torrent over a VPN". The app knows a VPN by its network interface. On the Mac a tunnel has a BSD name
// (utun3, ppp0, wg0). Windows names an adapter whatever its maker or owner called it, so the Mac's rule never
// saw one there: with the setting on, every torrent was refused although a VPN was up.
// The interface lists below are shaped as Node's os.networkInterfaces() gives them on each system.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { vpnStatus } = require('../src/main/vpn-adapters');

const v4 = (address, mac, more) => ({ address, netmask: '255.255.255.0', family: 'IPv4', mac, internal: false, cidr: address + '/24', ...more });
const v6 = (address, mac, more) => ({ address, netmask: 'ffff:ffff:ffff:ffff::', family: 'IPv6', mac, internal: false, cidr: address + '/64', scopeid: 7, ...more });
const NONE = '00:00:00:00:00:00';
const OFF = { active: false, name: null };

// A Windows PC with no VPN: Wi-Fi, and the virtual adapters such a machine collects.
const PC = {
  'Wi-Fi': [v6('fe80::1c2d:3e4f:5a6b:7c8d', 'a4:c3:f0:12:34:56'), v4('192.168.1.23', 'a4:c3:f0:12:34:56')],
  'Loopback Pseudo-Interface 1': [v6('::1', NONE, { internal: true }), v4('127.0.0.1', NONE, { internal: true })],
  'vEthernet (WSL (Hyper-V firewall))': [v4('172.26.64.1', '00:15:5d:0a:0b:0c')],
  'vEthernet (Default Switch)': [v4('172.19.224.1', '00:15:5d:01:02:03')],
  'VirtualBox Host-Only Network': [v4('192.168.56.1', '0a:00:27:00:00:12')],
  'VMware Network Adapter VMnet8': [v4('192.168.147.1', '00:50:56:c0:00:08')],
  'Local Area Connection* 2': [v4('192.168.137.1', 'a6:c3:f0:12:34:56')],          // its own Mobile hotspot
  'Teredo Tunneling Pseudo-Interface': [v6('2001:0:2851:782c:3c7a:1d4e:3f57:fee8', NONE)]
};
const win = (more) => vpnStatus({ ...PC, ...more }, 'win32');

test('Windows: a PC with no VPN has none, whatever virtual adapters it has', () => {
  assert.deepEqual(vpnStatus(PC, 'win32'), OFF);
  assert.deepEqual(win({ Ethernet: [v4('10.0.0.7', '3c:7c:3f:aa:bb:cc')] }), OFF, 'a private address on a network card is a home network');
});

test('Windows: the VPNs people use for this are seen, each by the adapter it makes', () => {
  const VPNS = {
    NordLynx: [v4('10.5.0.2', NONE)],
    ProtonVPN: [v4('10.2.0.2', NONE)],
    Mullvad: [v6('fc00:bbbb:bbbb:bb01::5:d1c2', NONE), v4('10.64.0.3', NONE)],
    'office': [v4('10.8.3.4', NONE)],                                              // a WireGuard tunnel carries the name of its file
    wg0: [v4('172.16.0.2', NONE)],
    'OpenVPN Wintun': [v4('10.8.0.6', NONE)],
    'OpenVPN Data Channel Offload': [v4('10.8.0.6', NONE)],
    'OpenVPN TAP-Windows6': [v4('10.8.0.6', '00:ff:5a:1b:2c:3d')],
    'Ethernet 2': [v4('10.8.0.6', '00:FF:9B:11:22:33')],                           // TAP-Windows under the name Windows gave it
    'Local Area Connection': [v4('10.211.1.5', '00:ff:aa:bb:cc:dd')],
    'VPN Connection': [v4('10.10.10.2', NONE, { netmask: '255.255.255.255' })],     // Windows' own client: a PPP adapter
    'Work': [v4('192.168.80.14', NONE, { netmask: '255.255.255.255' })],            // the same, named by its owner (IKEv2)
    'Cisco AnyConnect Secure Mobility Client Connection': [v4('10.20.30.40', '00:05:9a:3c:7a:00')],
    'ExpressVPN': [v4('100.64.100.2', NONE)],
    'WindscribeWireguard': [v4('100.71.10.8', NONE)]
  };
  for (const [name, addresses] of Object.entries(VPNS)) assert.deepEqual(win({ [name]: addresses }), { active: true, name }, name);
});

test('Windows: a VPN on a public address counts when its name says it is one', () => {
  assert.deepEqual(win({ 'University VPN': [v4('131.111.8.42', NONE)] }), { active: true, name: 'University VPN' });
  assert.deepEqual(win({ 'L2TP home': [v4('84.12.7.9', NONE)] }), { active: true, name: 'L2TP home' });
});

// A VPN wrongly seen lets a torrent out on the bare connection. One wrongly missed only refuses a torrent.
test('Windows: when in doubt there is no VPN', () => {
  const NOT = {
    // A tunnel adapter that is up but was given nothing: no address, or one it made up for itself.
    'OpenVPN TAP-Windows6': [v4('169.254.71.12', '00:ff:5a:1b:2c:3d', { netmask: '255.255.0.0' })],
    NordLynx: [v6('fe80::d1c2:1', NONE)],
    Mullvad: [],
    // Broadband or dial-up made on the PC itself is a PPP adapter with no hardware address, as a VPN is.
    'Broadband Connection': [v4('10.33.4.1', NONE, { netmask: '255.255.255.255' })],  // its name says what it is
    'Breitbandverbindung': [v4('91.12.44.7', NONE, { netmask: '255.255.255.255' })],  // its public address does
    'Conexión de banda ancha': [v4('100.72.3.9', NONE)],                              // and so does a carrier's shared one
    'Dial-up Connection': [v4('62.3.1.9', NONE)],
    'Cellular': [v4('10.120.4.2', NONE)],
    'Mobile Broadband': [v4('10.120.4.2', '02:80:37:ec:02:00')],
    // Not a way out for a torrent unless an exit node is chosen, which cannot be seen from here.
    Tailscale: [v4('100.101.102.103', NONE)],
    // Names that say what else the adapter is win, even beside the word.
    'vEthernet (VPN lab)': [v4('172.30.0.1', '00:15:5d:0a:0b:0c')],
    'Loopback VPN test': [v4('10.9.9.9', '02:00:4c:4f:4f:50')]
  };
  for (const [name, addresses] of Object.entries(NOT)) assert.deepEqual(win({ [name]: addresses }), OFF, name);
  assert.deepEqual(win(NOT), OFF, 'nor all of them together');
});

test('Windows: what cannot be read is no VPN', () => {
  for (const odd of [null, undefined, '', 'NordLynx', 42, [], { NordLynx: null }, { NordLynx: 'up' }, { NordLynx: [null, 7, {}] },
    { NordLynx: [{ family: 'IPv4', address: 'not an address', mac: NONE, internal: false }] }, { NordLynx: [{ family: 'IPv4', mac: NONE, internal: false }] },
    { NordLynx: [{ family: 'IPv4', address: '0.0.0.0', mac: NONE, internal: false }] }, { NordLynx: [{ family: 'IPv4', address: '10.5.0.2', mac: NONE, internal: true }] },
    { NordLynx: [{ family: 4, address: '10.5.0.2', mac: NONE, internal: false }] }]) {
    assert.deepEqual(vpnStatus(odd, 'win32'), OFF, JSON.stringify(odd));
  }
  const throws = new Proxy({}, { ownKeys() { throw new Error('no'); } });
  assert.deepEqual(vpnStatus(throws, 'win32'), OFF);
  assert.deepEqual(vpnStatus(throws, 'darwin'), OFF);
});

test('Windows: an adapter with no hardware address listed without one is still read', () => {
  assert.deepEqual(win({ NordLynx: [{ family: 'IPv4', address: '10.5.0.2', internal: false }] }), { active: true, name: 'NordLynx' }, 'by its name');
  assert.deepEqual(win({ office: [{ family: 'IPv4', address: '10.5.0.2', internal: false }] }), OFF, 'with neither a name nor an address to go by, no');
});

// ---- the Mac's rule, as it was

const MAC = {
  lo0: [v4('127.0.0.1', NONE, { internal: true })],
  en0: [v6('fe80::10c2:1', 'f0:18:98:01:02:03'), v4('192.168.1.20', 'f0:18:98:01:02:03')],
  awdl0: [v6('fe80::20c2:1', '3e:22:fb:01:02:03')],
  utun0: [v6('fe80::30c2:1', NONE)], utun1: [v6('fe80::40c2:1', NONE)],            // macOS's own, with no IPv4: not a VPN
  bridge0: [v4('192.168.2.1', '82:17:01:02:03:04')]
};
test('the Mac: a tunnel by its BSD name, up with an IPv4, and nothing else', () => {
  assert.deepEqual(vpnStatus(MAC, 'darwin'), OFF);
  for (const name of ['utun3', 'ppp0', 'tun0', 'tap0', 'wg0', 'ipsec0', 'UTUN9']) {
    assert.deepEqual(vpnStatus({ ...MAC, [name]: [v4('10.8.0.2', NONE)] }, 'darwin'), { active: true, name }, name);
  }
  assert.deepEqual(vpnStatus({ ...MAC, utun3: [v4('100.101.102.103', NONE)] }, 'darwin'), { active: true, name: 'utun3' }, 'any address, as before');
  assert.deepEqual(vpnStatus({ ...MAC, utun3: [v4('169.254.1.2', NONE)] }, 'darwin'), { active: true, name: 'utun3' });
  // Windows' evidence means nothing there: the name alone decides.
  assert.deepEqual(vpnStatus({ ...MAC, NordLynx: [v4('10.5.0.2', NONE)], en5: [v4('10.8.0.6', '00:ff:5a:1b:2c:3d')] }, 'darwin'), OFF);
  assert.deepEqual(vpnStatus({ ...MAC, utun3: [v4('10.8.0.2', NONE, { internal: true })] }, 'darwin'), OFF);
  // And the Mac's names mean nothing more on Windows than the adapter itself shows.
  assert.deepEqual(vpnStatus({ ...PC, utun3: [v4('84.1.2.3', 'a4:c3:f0:12:34:57')] }, 'win32'), OFF);
});

test('anything that is not Windows reads as the Mac does', () => {
  for (const platform of ['linux', 'freebsd', undefined]) {
    if (platform === undefined && process.platform === 'win32') continue; // with nothing said it is this machine's own rule
    assert.deepEqual(vpnStatus({ eth0: [v4('192.168.1.5', '52:54:00:01:02:03')], wg0: [v4('10.0.0.2', NONE)] }, platform), { active: true, name: 'wg0' });
  }
});

// ---- main.js asks this module, with the interfaces of the machine it runs on

test('main.js: vpn:status answers from this rule, and "no VPN" if anything goes wrong', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  const a = main.indexOf('  function vpnStatus() {'), b = main.indexOf("  ipcMain.handle('vpn:status'", a);
  assert.ok(a > 0 && b > a);
  const status = (platform, interfaces) => {
    const ctx = { require: require('module').createRequire(path.join(__dirname, '../src/main/main.js')), process: { platform }, os: { networkInterfaces: interfaces } };
    return JSON.parse(JSON.stringify(vm.runInNewContext(main.slice(a, b) + '\nvpnStatus();', ctx)));
  };
  assert.deepEqual(status('win32', () => ({ ...PC, NordLynx: [v4('10.5.0.2', NONE)] })), { active: true, name: 'NordLynx' });
  assert.deepEqual(status('win32', () => PC), OFF);
  assert.deepEqual(status('darwin', () => ({ ...MAC, utun4: [v4('10.8.0.2', NONE)] })), { active: true, name: 'utun4' });
  assert.deepEqual(status('darwin', () => ({ ...PC, NordLynx: [v4('10.5.0.2', NONE)] })), OFF);
  assert.deepEqual(status('win32', () => { throw new Error('no interfaces'); }), OFF);
});
