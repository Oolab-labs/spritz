'use strict';

// Is a VPN up? For the optional "only torrent over a VPN" rule: honest detection from the machine's own
// network interfaces (os.networkInterfaces()), no bundled VPN. Pure, so each platform's rule is tested on the
// other.
//
// macOS (and anything that is not Windows), as it has always been: a tunnel interface is known by its BSD
// name (utun0, ppp0, tun0, tap0, wg0, ipsec0), and one that is up with an IPv4 address is a VPN.
//
// Windows names an adapter whatever its maker or its owner called it ("NordLynx", "ProtonVPN", "Mullvad",
// "OpenVPN Wintun", "Ethernet 2", "office"), so the Mac's rule never saw a VPN there: with the setting on,
// every torrent was refused although one was up. Node tells three things about an adapter: its name, its
// hardware address and its addresses. (Only adapters that are up are listed at all.) A tunnel shows in them:
//   - No hardware address (00:00:00:00:00:00). A tunnel that carries IP packets and not Ethernet frames has
//     none: Wintun and WireGuard (which WireGuard itself, NordLynx, ProtonVPN, Mullvad and newer OpenVPN are
//     built on), and the PPP and IKEv2 adapters of Windows' own VPN client.
//   - A hardware address starting 00:ff. The TAP-Windows driver of older OpenVPN, and of every VPN app that
//     ships its own copy of it, makes its addresses up under that prefix.
//   - A name that says so: "…VPN…", or the driver or protocol it runs on.
//
// It must fail closed: a VPN wrongly seen lets a torrent out on the bare connection, while one wrongly missed
// only refuses a torrent. So, on Windows:
//   - An adapter with no real address does not count: none at all, or a self-assigned 169.254.x.x one, which
//     is what an adapter that is up but was given nothing shows.
//   - An adapter with no hardware address and no telling name counts only with a private address (10.x,
//     172.16–31.x, 192.168.x), which is what a VPN hands out. A broadband or dial-up connection made on the PC
//     itself is a PPP adapter too and looks the same in every other way; its address is a public one, or one
//     of the carrier's shared 100.64–127.x. (Tailscale's addresses are in that range as well. It is not
//     counted: a torrent does not travel through it unless an exit node is chosen, which cannot be seen here.)
//   - A name that says what else the adapter is (a virtual switch, a broadband or mobile connection) wins over
//     everything above.
// What is left open: a broadband connection dialled on the PC, by a carrier that hands out 10.x addresses, under
// a name that does not say what it is. Nothing Node reports tells it from a VPN made the same way (PPTP, L2TP).
const TUNNEL_NAME = /^(utun|ppp|tun|tap|wg|ipsec)/i;

function byBsdName(ifaces) {
  for (const name of Object.keys(ifaces)) {
    if (!TUNNEL_NAME.test(name)) continue;
    for (const a of ifaces[name] || []) if (a.family === 'IPv4' && !a.internal) return { active: true, name };
  }
  return { active: false, name: null };
}

const NO_HARDWARE = '00:00:00:00:00:00';
const TAP_WINDOWS = /^00:ff:/i;
const SAYS_VPN = /vpn|wireguard|wintun|openvpn|nordlynx|mullvad|\btap\b|anyconnect|globalprotect|forti(net|client)|ipsec|ikev2|l2tp|pptp|sstp/i;
const SAYS_OTHERWISE = /loopback|teredo|isatap|6to4|bluetooth|vethernet|hyper-v|virtualbox|vmware|vmnet|docker|wsl|npcap|broadband|dial-?up|pppoe|cellular|mobile|wwan/i;

const octets = (address) => { const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(address || '')); return m ? m.slice(1).map(Number) : null; };
// An address the adapter was given and can use: not its own loopback, not "none", not self-assigned.
function real(a) {
  if (!a || a.family !== 'IPv4' || a.internal) return false;
  const o = octets(a.address);
  return !!o && o[0] !== 0 && o[0] !== 127 && !(o[0] === 169 && o[1] === 254);
}
function isPrivate(a) {
  const o = octets(a.address);
  return o[0] === 10 || (o[0] === 172 && o[1] >= 16 && o[1] <= 31) || (o[0] === 192 && o[1] === 168);
}

function byWindowsAdapter(ifaces) {
  for (const name of Object.keys(ifaces)) {
    const given = (ifaces[name] || []).filter(real);
    if (!given.length || SAYS_OTHERWISE.test(name)) continue;
    const mac = String(given[0].mac || '').toLowerCase();
    if (SAYS_VPN.test(name) || TAP_WINDOWS.test(mac) || (mac === NO_HARDWARE && given.some(isPrivate))) return { active: true, name };
  }
  return { active: false, name: null };
}

// ifaces: what os.networkInterfaces() returns. Answers { active, name } with the adapter's name, or
// { active: false, name: null }. Anything it cannot read is no VPN.
function vpnStatus(ifaces, platform = process.platform) {
  try {
    if (ifaces && typeof ifaces === 'object') return platform === 'win32' ? byWindowsAdapter(ifaces) : byBsdName(ifaces);
  } catch (e) {}
  return { active: false, name: null };
}

module.exports = { vpnStatus };
