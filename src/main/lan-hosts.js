'use strict';

// Host lists shared by the Cast eureka sweep (cast.js) and the DLNA unicast SSDP sweep (dlna.js),
// so both walk exactly the same subnets and accept exactly the same manual addresses.
//
// Since Windows it is also the one answer to "which of this computer's addresses is on the home
// network", which lanserver.js asks for the address it tells a TV to fetch from. macOS names its
// network cards en0, en1 (Linux: eth0), so there the question is answered by the name, as it always
// was. Windows names them for people — "Wi-Fi", "Ethernet 2", "vEthernet (WSL)", a VPN's own name —
// in the user's language, and they can be renamed; see windowsAdapters below.
//
// Every function takes the interface map rather than reading `os` itself: the callers' `os` is the
// one tests stub (test/discovery-retry.test.js), and a direct require here would read the real
// machine's NICs. `platform` is a parameter so that each platform's rule can be tested on the other.

const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/;
const isV4 = (a) => a.family === 'IPv4' || a.family === 4;
function isPrivate(a) {
  const o = a.split('.').map(Number);
  return o[0] === 10 || (o[0] === 192 && o[1] === 168) || (o[0] === 172 && o[1] >= 16 && o[1] <= 31);
}

// ---- Windows: which adapters are the home network -----------------------------------------------
// Nothing in the name says "this is the LAN", so the LAN is found by what it is not. Two signs that
// an adapter is not a network card on the home network:
//   - its name is one that virtual switches, VPNs and tunnels give their adapters;
//   - its hardware address has no maker (a tunnel: WireGuard, Tailscale, a dial-up VPN) or the maker
//     is a virtual one: 00:15:5d Hyper-V (and WSL, Docker), 00:50:56 / 00:0c:29 / 00:05:69 VMware,
//     08:00:27 / 0a:00:27 VirtualBox, 00:ff TAP-Windows (OpenVPN and the VPNs built on it).
// Either sign alone can be wrong. Windows running inside a virtual machine has a virtual maker's
// address on its only connection; a PC whose network goes through a Hyper-V external switch has its
// LAN address on an adapter called "vEthernet (…)", with the real card's hardware address. So the
// adapters with the FEWEST signs are the LAN, not only those with none: a tunnel never beats a real
// card, and a machine with nothing but "virtual" adapters still casts. The hardware address counts double:
// an external switch carries the real card's, and VirtualBox's own adapter can be called "Ethernet 3".
const VIRTUAL_NAME = /^(vEthernet|VMware|VirtualBox|Hyper-V|Bluetooth|Loopback|Tailscale|ZeroTier|WireGuard|OpenVPN|TAP|Npcap)|VPN/i;
const VIRTUAL_MAC = /^(00:00:00:00:00:00$|00:15:5d|00:50:56|00:0c:29|00:05:69|08:00:27|0a:00:27|00:ff)/i;
const signsOf = (name, a) => (VIRTUAL_NAME.test(name) ? 1 : 0) + (VIRTUAL_MAC.test(String(a.mac || '')) ? 2 : 0);
// "Local Area Connection* 2" (the star is there in every language): an adapter Windows makes for
// itself, for Wi-Fi Direct and the mobile hotspot. A TV can be on it, so it is still swept, but the
// TV is far more likely on the network the PC itself is on: it comes after the others.
const OWN_MAKING = /\* ?\d+$/;

// Every private IPv4 address this PC has, the likeliest home network first: [{ name, address, netmask, signs }].
function windowsAdapters(ifaces) {
  const out = [];
  for (const name of Object.keys(ifaces || {})) {
    for (const a of ifaces[name] || []) {
      if (a.internal || !isV4(a) || !PRIVATE.test(a.address)) continue;
      out.push({ name, address: a.address, netmask: a.netmask, signs: signsOf(name, a), last: OWN_MAKING.test(name) ? 1 : 0, at: out.length });
    }
  }
  return out.sort((a, b) => a.signs - b.signs || a.last - b.last || a.at - b.at)
    .map(({ name, address, netmask, signs }) => ({ name, address, netmask, signs }));
}

// The addresses whose /24 the sweeps walk.
//   macOS    physical-LAN private IPv4s only (skip loopback + VPN/tunnel interfaces), by name.
//   Windows  the adapters with the fewest signs of being virtual (above).
function lanSubnets(ifaces, platform = process.platform) {
  if (platform === 'win32') {
    const all = windowsAdapters(ifaces);
    return all.filter((a) => a.signs === all[0].signs).map((a) => a.address);
  }
  const out = [];
  for (const name of Object.keys(ifaces || {})) {
    if (!/^(en|eth)/i.test(name)) continue; // physical NICs only
    for (const a of ifaces[name] || []) {
      if (a.internal) continue;
      if (!isV4(a)) continue;
      if (!PRIVATE.test(a.address)) continue;
      out.push(a.address);
    }
  }
  return out;
}

const octets = (ip) => String(ip || '').split('.').map(Number);
const isIPv4 = (ip) => /^\d{1,3}(\.\d{1,3}){3}$/.test(String(ip || '')) && octets(ip).every((o) => o <= 255);
// Are two addresses on the same network, by this adapter's netmask? An adapter that does not say
// (a test's stand-in) is taken as the /24 a home router hands out. A mask wider than /8 is a tunnel
// saying "everything is mine", which is no proof of sharing a network with anything.
function sameSubnet(a, b, netmask) {
  const x = octets(a), y = octets(b), m = isIPv4(netmask) ? octets(netmask) : [255, 255, 255, 0];
  return m[0] === 255 && [0, 1, 2, 3].every((i) => (x[i] & m[i]) === (y[i] & m[i]));
}
// This computer's own address on the network `host` is on, or null: the address that host can reach.
// Any adapter counts, whatever its name: sharing a network with the TV is the proof. A real card
// before a virtual one when both claim the network.
function addressFacing(host, ifaces) {
  if (!isIPv4(host)) return null;
  const all = [];
  for (const name of Object.keys(ifaces || {})) {
    for (const a of ifaces[name] || []) {
      if (a.internal || !isV4(a) || !isIPv4(a.address) || !sameSubnet(a.address, host, a.netmask)) continue;
      all.push({ address: a.address, signs: signsOf(name, a), at: all.length });
    }
  }
  all.sort((a, b) => a.signs - b.signs || a.at - b.at);
  return all.length ? all[0].address : null;
}

// The private-LAN IPv4 a TV can route to: the address its URLs name. null when there is none.
//   macOS    Prefer physical NICs (en/eth) on a private subnet — a Mac with an active VPN exposes
//            utun/ppp interfaces whose address the TV can't reach, and returning that breaks every
//            LAN-served cast (AirPlay-HLS, DLNA, Chromecast).
//   Windows  the likeliest home-network adapter (windowsAdapters); with `peer`, the TV's own address,
//            the adapter that shares a network with it comes first.
function lanAddress(ifaces, platform = process.platform, peer = null) {
  if (platform === 'win32') {
    const all = windowsAdapters(ifaces);
    return (peer && addressFacing(peer, ifaces)) || (all.length ? all[0].address : null);
  }
  const phys = []; // private IPv4 on a physical NIC: {name, addr}
  let fallback = null;
  for (const name of Object.keys(ifaces || {})) {
    for (const ni of ifaces[name] || []) {
      if (ni.family !== 'IPv4' || ni.internal || !isPrivate(ni.address)) continue;
      if (/^(en|eth)/i.test(name)) phys.push({ name, addr: ni.address });
      else if (!fallback) fallback = ni.address; // bridge/other private, not VPN-public
    }
  }
  // Prefer the PRIMARY NIC (lowest en/eth index) — the TV is on the main Wi-Fi/Ethernet, not a
  // secondary en5/en7 (Thunderbolt-bridge / iPhone-USB) which is a different segment the TV can't
  // reach. Returning that address makes the receiver's HTTP GET fail → cast connects but no video.
  phys.sort((a, b) => (parseInt((a.name.match(/\d+/) || [99])[0], 10)) - (parseInt((b.name.match(/\d+/) || [99])[0], 10)));
  return phys.length ? phys[0].addr : fallback;
}

// A URL on this computer's LAN server, as the TV at `tvHost` can reach it (Chromecast and DLNA, where
// the TV's address is known by the time the film is sent). lanserver.js names its host once, when it
// builds the URL, without knowing which TV will ask: with two adapters that look equally real (a VPN
// whose adapter is called "Ethernet 2", a second network card) it can name the one this TV is not
// on, and the cast connects and shows nothing. The server listens on every address, so naming the
// adapter that shares the TV's network is always right. A URL that does not name one of this
// computer's own addresses is somebody else's and is left alone, as is everything on macOS.
function urlFacing(url, tvHost, ifaces, platform = process.platform) {
  if (platform !== 'win32' || typeof url !== 'string') return url;
  const m = /^(https?:\/\/)(\d{1,3}(?:\.\d{1,3}){3})(?=[:/?#]|$)/i.exec(url);
  if (!m) return url;
  const own = Object.keys(ifaces || {}).some((name) => (ifaces[name] || []).some((a) => isV4(a) && a.address === m[2]));
  const mine = own ? addressFacing(tvHost, ifaces) : null;
  return mine && mine !== m[2] ? m[1] + mine + url.slice(m[0].length) : url;
}

// The Settings "Manual TV addresses" CSV. IPv4 literals only, because these get probed directly;
// de-duplicated so a repeated address is not probed twice per sweep.
function parseHosts(csv) {
  return [...new Set(String(csv || '').split(',').map((x) => x.trim())
    .filter((x) => /^\d{1,3}(\.\d{1,3}){3}$/.test(x)))];
}

module.exports = { lanSubnets, lanAddress, addressFacing, urlFacing, windowsAdapters, parseHosts };
