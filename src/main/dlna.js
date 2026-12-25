'use strict';

// DLNA / UPnP "play to" (main process). For TVs that speak neither AirPlay nor Google
// Cast but DO expose a UPnP MediaRenderer (many LG/Samsung/Sony sets, and DLNA boxes).
//
// Discovery: SSDP M-SEARCH for MediaRenderer → fetch each device's description XML →
// pull friendlyName + the AVTransport/RenderingControl control URLs.
// Control: SOAP to AVTransport — SetAVTransportURI(LAN media URL + DIDL) then Play;
// plus Pause/Stop/Seek/GetPositionInfo and RenderingControl SetVolume.
// The media URL is the same 0.0.0.0 LAN server URL used by AirPlay/Cast (remux-aware).

const EventEmitter = require('events');
const dgram = require('dgram');
const http = require('http');
const os = require('os');
const fs = require('fs');
const { URL } = require('url');
const { flagsFor } = require('./dlna-flags'); // shared with lanserver.js: these strings must match byte for byte

// Opt-in plain-file diagnostic log (set SPRITZ_DEBUG=1 to enable; open /tmp/spritz-dlna.log in Finder).
// Off by default so a public build never writes device names / media URLs to world-readable /tmp.
// (On Windows the file is in the user's temp folder: see debug-log.js.)
const DBG = !!process.env.SPRITZ_DEBUG;
const DLOG = require('./debug-log').debugLogPath('dlna');
if (DBG) { try { fs.writeFileSync(DLOG, '[dlna] log started\n'); } catch (e) {} }
function dlog(m) { if (!DBG) return; try { fs.appendFileSync(DLOG, m + '\n'); } catch (e) {} try { console.log(m); } catch (e) {} }

const SSDP_ADDR = '239.255.255.250', SSDP_PORT = 1900;
const AVT = 'urn:schemas-upnp-org:service:AVTransport:1';
const RCS = 'urn:schemas-upnp-org:service:RenderingControl:1';

// Only follow LOCATION URLs on the local/private network (SSRF guard). The LOCATION
// comes from an unauthenticated SSDP response, so be strict: require a real dotted-quad
// in a private range (rejects octal/hex/decimal/short-form IP tricks and IPv6) or a
// .local name, and never loopback (no self-targeting).
function isLanUrl(u) {
  try {
    const h = new URL(u).hostname.toLowerCase();
    if (!h || h === 'localhost' || h.includes(':')) return false; // no IPv6 / loopback
    if (/\.local$/.test(h)) return true;
    const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return false;
    const o = m.slice(1).map(Number);
    if (o.some((x) => x > 255)) return false;
    // RFC1918 + link-local. (169.254/16 kept so a TV without DHCP is still reachable; the cloud
    // metadata-endpoint SSRF that motivated dropping it doesn't apply to a desktop app on a home LAN.)
    return o[0] === 10 || (o[0] === 192 && o[1] === 168) || (o[0] === 172 && o[1] >= 16 && o[1] <= 31) || (o[0] === 169 && o[1] === 254);
  } catch (e) { return false; }
}
const xmlEsc = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
// Linear-time scans: the regexes these replaced went quadratic on a crafted description and froze
// the main process. See xml-scan.js.
const { tag, blocks } = require('./xml-scan');
// A UPnP control response carries a fault on rejection: a SOAP <Fault> wrapping
// <UPnPError><errorCode>714</errorCode><errorDescription>…</errorDescription></UPnPError>. Returns e.g.
// "714 Illegal MIME-type" so we can SURFACE the TV's real reason instead of silently reporting success.
function soapFault(xml) {
  if (!xml) return null;
  const code = tag(xml, 'errorCode');
  if (code) { const d = tag(xml, 'errorDescription'); return code + (d ? ' ' + d : ''); }
  if (/<(?:\w+:)?Fault\b/i.test(xml)) return tag(xml, 'faultstring') || 'SOAP fault';
  return null;
}

// Every response here is a device description or a SOAP reply — kilobytes of XML from an
// unauthenticated source on the LAN, discovered by shouting into a multicast group. A device that
// answers a description fetch with an endless body would otherwise be accumulated into a string
// until the main process dies, and nothing about SSDP proves the responder is a television.
// 1MB is orders of magnitude above any real device description; the largest seen is a few KB.
const MAX_BODY = 1024 * 1024;
// A device DESCRIPTION gets a much tighter cap. It is fetched from whatever answered a multicast
// search, before anything is known about the sender, and is re-fetched from the cache on every
// discovery; real ones are a few KB. 64 KB is still an order of magnitude of headroom.
const MAX_DESCRIPTION = 64 * 1024;
// A reply whose connection drops after the headers (the TV's UPnP stack restarting, Wi-Fi, standby) emits
// neither the response's 'end' nor the request's 'error', and the socket timeout goes with the socket — so
// the caller never heard back. The DLNA poll waits for both of its requests before the next round, and one
// such reply stopped it for the rest of the cast (sweep 2026-12-14). The response's own 'error'/'close'
// now answer too, and `done` keeps it to one answer whichever of them comes first.
function httpReq(opts, body, cb, timeoutMs, maxBody) {
  const limit = maxBody || MAX_BODY;
  let answered = false;
  const done = (...a) => { if (answered) return; answered = true; cb(...a); };
  const req = http.request(opts, (res) => {
    let d = '', n = 0, over = false, ended = false;
    res.on('data', (c) => {
      if (over) return;
      n += c.length;
      if (n > limit) { over = true; req.destroy(new Error('response too large')); return; }
      d += c;
    });
    res.on('end', () => { ended = true; if (!over) done(null, res, d); });
    res.on('error', (e) => done(e));
    res.on('close', () => { if (!ended) done(new Error(over ? 'response too large' : 'connection closed mid-reply')); });
  });
  req.on('error', (e) => done(e)); req.setTimeout(timeoutMs || 6000, () => req.destroy(new Error('timeout')));
  if (body) req.write(body); req.end();
  return req;
}
// Per-action SOAP budgets. A blanket 6s was wrong in both directions: Play/SetAVTransportURI make
// the TV open and buffer the stream before answering (an LG can sit well past 6s on a cold start,
// and a spurious timeout there leaves a session half-established), while a status poll that hasn't
// answered in 2s is simply not going to. Polls stay tight so the UI can't stall behind them.
// SPRITZ_SOAP_TIMEOUT_SCALE shrinks every budget proportionally. The timeout behaviour itself is
// what the regression tests exercise — a Play that times out while the renderer is in fact playing
// must not be reported as failure — so they have to wait one out, and at full scale that single
// test took 30s of a 30s suite. A suite that slow stops being run, which costs more than it saves.
// Tests set 0.02 (Play: 20s -> 400ms); anything unset or unparseable leaves production untouched.
const TSCALE = (() => {
  const v = parseFloat(process.env.SPRITZ_SOAP_TIMEOUT_SCALE || '');
  return Number.isFinite(v) && v > 0 && v <= 1 ? v : 1;
})();
const SOAP_TIMEOUT = { SetAVTransportURI: 20000, Play: 20000, Stop: 10000, Seek: 10000,
  GetPositionInfo: 2500, GetTransportInfo: 2500, SetVolume: 4000 };
for (const k of Object.keys(SOAP_TIMEOUT)) SOAP_TIMEOUT[k] = Math.max(50, Math.round(SOAP_TIMEOUT[k] * TSCALE));
const httpGet = (url, cb, maxBody) => { try { const u = new URL(url); return httpReq({ host: u.hostname, port: u.port || 80, path: u.pathname + u.search, method: 'GET' }, null, cb, undefined, maxBody); } catch (e) { cb(e); } };

const { lanSubnets, urlFacing, parseHosts } = require('./lan-hosts'); // same rule as cast.js, so the unicast SSDP sweep walks exactly the subnets the eureka sweep does
// User-entered addresses (Settings) — probed by the unicast sweep alongside normal SSDP, for
// renderers that never answer a broadcast.
let userHosts = [];
function setManualHosts(csv) { userHosts = parseHosts(csv); }

// Durable last-good renderer cache. The LG's SSDP responder is INTERMITTENT — it answers unicast
// M-SEARCH right after cast activity and goes silent when idle, while its UPnP HTTP stack stays up
// (description XML at :1366 answers in ~16ms regardless). So SSDP alone makes DLNA "come and go".
// Remembering the LOCATION URLs lets startDiscovery() re-fetch them over plain HTTP and find the TV
// with no SSDP reply at all. Advisory only: the full /24 sweep still runs unconditionally, so a
// DHCP lease change can't strand discovery on a stale cache.
const CACHE_FILE = (() => {
  // Overridable so concurrent test files do not share one cache. node --test runs files in
  // parallel, and a single shared path meant one suite's seed/restore clobbered another's — which
  // showed up as a real-looking discovery failure in an unrelated, previously passing test.
  if (process.env.SPRITZ_DLNA_CACHE) return process.env.SPRITZ_DLNA_CACHE;
  try { return require('path').join(require('electron').app.getPath('userData'), 'dlna-renderers.json'); }
  catch (e) { return require('path').join(os.homedir(), '.spritz-dlna-renderers.json'); } // non-Electron (tests)
})();
function loadCache() {
  try { const j = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')); return Array.isArray(j) ? j.filter((x) => x && x.location) : []; }
  catch (e) { return []; }
}
function saveCache(list) { try { fs.writeFileSync(CACHE_FILE, JSON.stringify(list.slice(0, 8))); } catch (e) {} }
function knownHosts() { return loadCache().map((c) => c.host).filter(Boolean); }

// `platform` is a parameter so that what differs on Windows can be tested on a Mac; main.js passes nothing.
module.exports = function createDlna({ platform = process.platform } = {}) {
  const windows = platform === 'win32';
  // Which system's rules the helpers below are asked for: Windows', or the other (macOS and the Linux
  // the tests run on are one to them). Named outright rather than left to each helper's own default,
  // because this file is also run with a stand-in `process` that has no platform.
  const rules = windows ? 'win32' : 'darwin';
  // This computer's addresses on the home network, by the rule cast.js shares (lan-hosts.js).
  const lanAddresses = () => lanSubnets(os.networkInterfaces(), rules);
  const ev = new EventEmitter();
  const devices = new Map(); // location → device {host,name,udn,avControl,rcControl}
  let sock = null, timer = null, current = null;
  // Windows only: one more socket per LAN adapter, which the search to everyone is sent from (openSearchers).
  let searchers = [], searchersOn = '';
  const burstTimers = new Set(); // pending M-SEARCH probes, cancelled by stopDiscovery()
  let discoveryGeneration = 0;
  const discoveryRequests = new Set();
  // Every UPnP device on the LAN answers the periodic ssdp:all search (router, Hue, printer, NAS),
  // usually several times per probe with the same LOCATION. Only confirmed renderers land in
  // `devices`, so without these each of those replies started a fresh description GET + XML scan,
  // every 30 s for the whole session, and duplicate replies about the TV that arrived while its
  // first fetch was still running each started (and later saved and emitted) their own.
  const inflight = new Set(); // LOCATIONs whose description fetch is still running
  const nonRenderers = new Map(); // LOCATION -> when it was found to have no AVTransport
  // Forget a "not a renderer" verdict after a while: a LOCATION can change what answers it (DHCP
  // hands the address to another device, a firmware update enables the renderer).
  const NON_RENDERER_TTL = 10 * 60 * 1000;
  const health = require('./discovery-health').createDiscoveryHealth('dlna', state => ev.emit('discovery', state), { setTimeout, clearTimeout });

  function emitDevices() {
    health.found(devices.size);
    const list = [...devices.values()].map((d) => ({ id: 'dlna-' + d.location, type: 'dlna', name: d.name, location: d.location }));
    dlog('[dlna] emitDevices -> ' + list.length + ' device(s): ' + (list.map((d) => d.name).join(', ') || '(none)'));
    ev.emit('devices', list);
  }

  function fetchDevice(location) {
    const gen = discoveryGeneration;
    if (devices.has(location)) { dlog('[dlna] (already known) ' + location); return; }
    if (!isLanUrl(location)) { dlog('[dlna] IGNORED non-LAN LOCATION: ' + location); return; }
    if (inflight.has(location)) return;
    const seen = nonRenderers.get(location);
    if (seen !== undefined && Date.now() - seen < NON_RENDERER_TTL) return;
    inflight.add(location);
    let req;
    req = httpGet(location, (err, res, xml) => {
      discoveryRequests.delete(req);
      inflight.delete(location);
      if (gen !== discoveryGeneration || !sock) return;
      if (err) health.error(err, loadCache().some(c => c.location === location));
      if (err || !xml) { dlog('[dlna] description fetch FAILED: ' + location + ' · ' + (err && err.message)); return; }
      // only MediaRenderers (must have an AVTransport service)
      const renderer = new RegExp(AVT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(xml);
      health.reply(!renderer);
      if (!renderer) {
        dlog('[dlna] not a MediaRenderer (no AVTransport service): ' + location);
        if (nonRenderers.size >= 256) nonRenderers.clear(); // bounded: LOCATIONs come from unauthenticated replies
        nonRenderers.set(location, Date.now());
        return;
      }
      // friendlyName is an unbounded attacker-influenced string that reaches the device list, the
      // on-disk cache and the DIDL we send back. Bound it and drop control characters; it is a
      // label. (It reaches the DOM via textContent, checked — not innerHTML — so this is about
      // size and log/cache hygiene, not script injection.)
      const name = String(tag(xml, 'friendlyName') || 'DLNA Renderer')
        .replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 128) || 'DLNA Renderer';
      // URLBase comes from the device's OWN xml, and every control URL is resolved against it. An
      // SSDP responder is unauthenticated, so a hostile one could set it to an off-LAN host and
      // have every later SOAP action — with our media URL in the body — posted to the internet.
      // The LOCATION was LAN-checked; that check has to survive this redirection too.
      //
      // Host filtering was deliberately removed here once because it dropped the LG, whose control
      // URL sits on a different port from its LOCATION. So the rule is NOT "same host as LOCATION"
      // — it is "still on the LAN", which keeps the LG working and refuses the exfiltration.
      const base = (tag(xml, 'URLBase')) || new URL(location).origin;
      const ctrl = (svcType) => {
        for (const b of blocks(xml, 'service')) if (b.includes(svcType)) {
          const c = tag(b, 'controlURL'); if (!c) continue;
          try {
            const resolved = new URL(c, base).href;
            if (!isLanUrl(resolved)) { dlog('[dlna] REFUSED off-LAN controlURL: ' + resolved); continue; }
            return resolved;
          } catch (e) {}
        }
        return null;
      };
      const avControl = ctrl(AVT);
      if (!avControl) { dlog('[dlna] DROPPED "' + name + '" — has AVTransport in XML but no controlURL parsed · ' + location); return; }
      dlog('[dlna] FOUND renderer: "' + name + '" · avControl=' + avControl);
      const host = new URL(location).hostname;
      // Bound the map. Each distinct LOCATION string is a new entry, so one responder answering
      // with varying paths could otherwise grow it without limit and flood the device list.
      if (devices.size >= 64) { dlog('[dlna] device cap reached, ignoring ' + location); return; }
      // One row per TV. The LG gives its DLNA service a new port each time it is switched on, so a
      // TV that was off and on while Spritz was open came back at a new LOCATION. Its <UDN> is
      // permanent: an older entry with the same UDN is the same TV at a dead address, so drop it.
      const udn = String(tag(xml, 'UDN') || '').trim().slice(0, 128) || null;
      if (udn) for (const [loc, d] of devices) if (d.udn === udn && loc !== location) devices.delete(loc);
      devices.set(location, { location, host, name, udn, avControl, rcControl: ctrl(RCS) });
      // Remember it: this exact LOCATION is re-fetchable over HTTP even when SSDP goes quiet.
      saveCache([{ location, host, name, udn }].concat(loadCache().filter((c) => c.location !== location && !(udn && c.udn === udn))));
      emitDevices();
    }, MAX_DESCRIPTION);
    if (req) discoveryRequests.add(req);
  }

  // Query several search targets — some renderers (incl. LG webOS) answer one ST but not another.
  const STS = [AVT, 'urn:schemas-upnp-org:device:MediaRenderer:1', 'ssdp:all'];
  function search() {
    if (!sock) return;
    // Windows: the adapters this PC is on may not be the ones the searchers were opened on (a laptop
    // taken to another network, Wi-Fi after Ethernet).
    if (windows && lanAddresses().join(',') !== searchersOn) openSearchers();
    // From each LAN adapter's own socket where there are any (Windows), else from the one socket.
    const from = searchers.length ? searchers : [sock];
    for (const st of STS) {
      const msg = Buffer.from(['M-SEARCH * HTTP/1.1', 'HOST: ' + SSDP_ADDR + ':' + SSDP_PORT,
        'MAN: "ssdp:discover"', 'MX: 2', 'ST: ' + st, '', ''].join('\r\n'));
      for (const s of from) { try { s.send(msg, 0, msg.length, SSDP_PORT, SSDP_ADDR); } catch (e) {} }
    }
  }
  // A single UDP M-SEARCH is easily lost, so fire a short burst — the TV appears in ~1–6s instead of
  // possibly waiting for the 60s periodic re-search (which is why DLNA seemed to come and go).
  // Burst timers are tracked so stopDiscovery() can cancel them. They used to be fire-and-forget:
  // after teardown the remaining probes still fired, up to 8s later, against a socket that had just
  // been closed and set to null — pointless work for a discovery the caller explicitly stopped, and
  // enough to hold the event loop open (which is why the test suite idled for 8s after finishing).
  function later(fn, delay) {
    const id = setTimeout(() => { burstTimers.delete(id); fn(); }, delay);
    burstTimers.add(id);
  }
  function burst() {
    [0, 800, 2000, 4000, 8000].forEach((d) => later(search, d));
    [300, 5000].forEach((d) => later(unicastSweep, d)); // multicast-less networks (see below)
  }

  // Unicast M-SEARCH fallback. Plenty of home routers/APs silently drop 239.255.255.250 between
  // wireless clients (IGMP snooping with no querier, "multicast optimization"/Airtime Fairness) —
  // the TV is perfectly reachable by unicast but answers no multicast probe at all, so the renderer
  // list stays empty forever and DLNA looks dead. SSDP is just HTTPU, so the SAME M-SEARCH sent
  // straight at the TV's :1900 gets a normal reply. Sweep the local /24 exactly like cast.js's
  // eureka fallback — that unicast sweep is the only reason Chromecast kept working on such a LAN.
  // (Verified on an LG webOS NANO80T6A: zero multicast replies, instant unicast reply.)
  const UNI_STS = [AVT, 'urn:schemas-upnp-org:device:MediaRenderer:1']; // skip ssdp:all — 254 hosts × all-services is a lot of noise
  // A unicast M-SEARCH is NOT the multicast datagram sent to a different address: UDA 1.1 requires
  // HOST to name the TARGET, and MX is defined as multicast-only (it exists so many responders can
  // jitter their replies apart — a strict stack discards a unicast probe carrying it, and a lenient
  // one may sit on the reply for up to MX seconds for no reason). Build the unicast form properly.
  const uniMsg = (host, st) => Buffer.from([
    'M-SEARCH * HTTP/1.1', 'HOST: ' + host + ':' + SSDP_PORT, 'MAN: "ssdp:discover"',
    'ST: ' + st, 'USER-AGENT: ' + (windows ? 'Windows' : 'darwin') + '/' + os.release() + ' UPnP/1.1 Spritz', '', ''
  ].join('\r\n'));
  // …but the ONLY form ever observed to get a reply out of the LG is the multicast-shaped one
  // (HOST: 239.255.255.250, MX: 2) — and that observation couldn't be re-confirmed afterwards
  // because the TV's SSDP responder sleeps when idle, so neither form is proven against it.
  // Until one is, the first sweep sends BOTH and lets the device answer whichever it prefers;
  // later sweeps send only the spec-correct form to keep the traffic halved.
  const legacyMsg = (st) => Buffer.from(['M-SEARCH * HTTP/1.1', 'HOST: ' + SSDP_ADDR + ':' + SSDP_PORT,
    'MAN: "ssdp:discover"', 'MX: 2', 'ST: ' + st, '', ''].join('\r\n'));
  let sweptOnce = false;
  function unicastSweep() {
    if (!sock) return;
    const gen = discoveryGeneration, owner = sock;
    const hosts = knownHosts().concat(userHosts); // last-good renderers answer first
    for (const ip of lanAddresses()) {
      const base = ip.replace(/\.\d+$/, '.');
      for (let n = 1; n <= 254; n++) { const h = base + n; if (h !== ip && hosts.indexOf(h) < 0) hosts.push(h); }
    }
    if (!hosts.length) return;
    const both = !sweptOnce; // first sweep probes with both datagram forms (see uniMsg/legacyMsg)
    dlog('[dlna] unicast SSDP sweep over ' + hosts.length + ' host(s)' + (both ? ' (both forms)' : ''));
    // Stagger the sends: ~500 datagrams back-to-back can overrun the socket send buffer and looks
    // like a port scan to some APs. Spread them over ~1s in small chunks instead.
    let i = 0;
    const CHUNK = 16;
    const pump = () => {
      if (gen !== discoveryGeneration || sock !== owner || !sock || i >= hosts.length) return;
      for (let c = 0; c < CHUNK && i < hosts.length; c++, i++) {
        const h = hosts[i];
        for (const st of UNI_STS) {
          const msg = uniMsg(h, st);
          try { sock.send(msg, 0, msg.length, SSDP_PORT, h); } catch (e) {}
          if (both) { const lm = legacyMsg(st); try { sock.send(lm, 0, lm.length, SSDP_PORT, h); } catch (e) {} }
        }
      }
      later(pump, 40);
    };
    pump();
    sweptOnce = true;
  }

  // A reply to a search: where the device's description is.
  const heard = (gen) => (msg, rinfo) => {
    if (gen !== discoveryGeneration || !sock) return;
    const s = msg.toString();
    const m = /LOCATION:\s*(\S+)/i.exec(s);
    if (m) { const srv = /SERVER:\s*(.*)/i.exec(s); dlog('[dlna] SSDP resp from ' + (rinfo && rinfo.address) + ' LOCATION=' + m[1].trim() + (srv ? ' SERVER=' + srv[1].trim().slice(0, 60) : '')); fetchDevice(m[1].trim()); }
  };
  // Windows only. A search sent to everyone (239.255.255.250) leaves a Windows PC by one adapter
  // alone, the one with the best route, and with Hyper-V, WSL, VirtualBox or a VPN installed that is
  // often a virtual one no TV is on: the search was sent, and nothing on the home network heard it.
  // So each LAN adapter gets a socket of its own, bound to that adapter's address and told to send
  // by it; search() sends from those, and their replies are heard like the main socket's. The main
  // socket stays as it is on macOS, bound to no address: the sweep that asks each address in turn
  // goes out by it, by whichever adapter leads to that address.
  // A socket that cannot be opened on its adapter (the address went away a moment ago) is dropped;
  // with none left, search() falls back to the main socket.
  function closeSearchers() {
    for (const s of searchers) { try { s.close(); } catch (e) {} }
    searchers = [];
  }
  function openSearchers() {
    closeSearchers();
    const gen = discoveryGeneration, adapters = lanAddresses();
    searchersOn = adapters.join(',');
    for (const adapter of adapters) {
      let s = null;
      try { s = dgram.createSocket({ type: 'udp4', reuseAddr: true }); } catch (e) { continue; }
      const drop = () => { const i = searchers.indexOf(s); if (i >= 0) searchers.splice(i, 1); try { s.close(); } catch (e) {} };
      s.on('error', (error) => { dlog('[dlna] search socket on ' + adapter + ' dropped: ' + (error && error.message)); drop(); });
      s.on('message', heard(gen));
      searchers.push(s);
      try { s.bind(0, adapter, () => { try { s.setMulticastInterface(adapter); } catch (e) { drop(); } }); } catch (e) { drop(); }
    }
  }

  function startDiscovery({ retry = false } = {}) {
    if (sock && !retry) { emitDevices(); burst(); return; }
    if (retry) { stopDiscovery(); devices.clear(); nonRenderers.clear(); sweptOnce = false; }
    discoveryGeneration++;
    const gen = discoveryGeneration;
    health.start();
    emitDevices();
    sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    sock.on('error', error => { if (gen === discoveryGeneration) health.error(error); });
    sock.on('message', heard(gen));
    if (windows) openSearchers();
    sock.bind(() => { try { sock.setBroadcast(true); } catch (e) {} dlog('[dlna] discovery started — SSDP socket bound, sending M-SEARCH burst'); burst(); });
    // Don't wait on SSDP at all for renderers we've already met — re-fetch their description
    // directly. This is what makes the TV appear instantly when its SSDP responder is asleep.
    for (const c of loadCache()) { dlog('[dlna] re-probing cached renderer ' + c.location); fetchDevice(c.location); }
    timer = setInterval(() => { search(); unicastSweep(); }, 30000);
  }
  function stopDiscovery() {
    discoveryGeneration++; health.stop();
    for (const req of discoveryRequests) req.destroy(); discoveryRequests.clear(); inflight.clear();
    if (timer) { clearInterval(timer); timer = null; }
    burstTimers.forEach(id => clearTimeout(id)); burstTimers.clear();
    closeSearchers();
    try { if (sock) sock.close(); } catch (e) {} sock = null;
  }

  // --- SOAP control ---
  function soap(controlUrl, service, action, args, cb) {
    const argsXml = Object.entries(args).map(([k, v]) => `<${k}>${xmlEsc(v)}</${k}>`).join('');
    const body = `<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${action} xmlns:u="${service}">${argsXml}</u:${action}></s:Body></s:Envelope>`;
    let u; try { u = new URL(controlUrl); } catch (e) { return cb && cb(e); }
    httpReq({ host: u.hostname, port: u.port || 80, path: u.pathname + u.search, method: 'POST',
      // Connection: close — the LG's UPnP server handles keep-alive poorly and a reused socket is a
      // common cause of it going unresponsive after a few control requests.
      headers: { 'Content-Type': 'text/xml; charset="utf-8"', 'SOAPAction': '"' + service + '#' + action + '"', 'Content-Length': Buffer.byteLength(body), 'Connection': 'close' }
    }, body, (err, res, d) => cb && cb(err, d), SOAP_TIMEOUT[action]);
  }

  // UPnP res@duration format: H+:MM:SS.mmm
  function durHms(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
    const ms = Math.round(((Number(sec) || 0) - Math.floor(Number(sec) || 0)) * 1000);
    return h + ':' + String(m).padStart(2, '0') + ':' + String(ss).padStart(2, '0') + '.' + String(Math.min(999, ms)).padStart(3, '0');
  }

  function didl(url, title, contentType, subUrl, size, duration) {
    // 4th protocolInfo field carries DLNA flags — MUST be byte-identical to the HTTP
    // contentFeatures.dlna.org header lanserver.js sends for the SAME url, or strict webOS rejects.
    // Both sites now read the SAME function rather than each spelling the string out, so they cannot
    // drift apart. See dlna-flags.js for what the profiles mean and when the proxy becomes seekable.
    const dlnaFlags = flagsFor(url);
    // External-subtitle sidecar (webOS/Samsung): a text/srt <res> the TV fetches alongside the video,
    // plus the sec:CaptionInfoEx / pv:subtitleFileUri vendor extensions (different firmwares honour
    // different ones — all harmless if ignored). Embedded subs need none of this (TV reads them).
    const sub = subUrl
      ? '<res protocolInfo="http-get:*:text/srt:*">' + xmlEsc(subUrl) + '</res>' +
        '<sec:CaptionInfoEx sec:type="srt">' + xmlEsc(subUrl) + '</sec:CaptionInfoEx>' +
        '<sec:CaptionInfo sec:type="srt">' + xmlEsc(subUrl) + '</sec:CaptionInfo>' +
        '<pv:subtitleFileUri>' + xmlEsc(subUrl) + '</pv:subtitleFileUri><pv:subtitleFileType>srt</pv:subtitleFileType>'
      : '';
    // Standard UPnP <res> attributes. Strict webOS firmwares reject an item whose <res> they can't
    // profile — an attribute-less res is a known "this file cannot be recognized" cause. size + duration
    // are what every DLNA server (MiniDLNA/Plex/Serviio) sends; both are purely additive (a renderer that
    // doesn't need them ignores them) so this can't break a file that already plays. Omitted when unknown
    // (e.g. a still-downloading torrent proxy has no fixed size) so we never advertise a wrong value.
    // (Deliberately NO guessed DLNA.ORG_PN profile token — a wrong PN is itself a documented reject cause.)
    let resAttrs = '';
    if (size && Number(size) > 0) resAttrs += ' size="' + Math.floor(Number(size)) + '"';
    if (duration && Number(duration) > 0) resAttrs += ' duration="' + durHms(duration) + '"';
    return '<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:sec="http://www.sec.co.kr/" xmlns:pv="http://www.pv.com/pvns/">' +
      '<item id="0" parentID="-1" restricted="1"><dc:title>' + xmlEsc(title || 'Spritz') + '</dc:title>' +
      '<upnp:class>object.item.videoItem</upnp:class>' +
      '<res protocolInfo="http-get:*:' + (contentType || 'video/mp4') + ':' + dlnaFlags + '"' + resAttrs + '>' + xmlEsc(url) + '</res>' + sub + '</item></DIDL-Lite>';
  }

  // load(location, media, cb) — media = {url, title, contentType, subtitleUrl, size, duration, startSec}
  // Every load and stop bumps this. A load's failure is still its caller's (cb), but the module-wide
  // 'error' — which main hands to the renderer, which tears down whatever cast is CURRENT — is raised
  // only by the latest load still in force: a stale fault arriving after a Stop or a newer load showed
  // "TV rejected the file", or handed a newer, playing cast back to the Mac (sweep 2026-12-14).
  let loadGen = 0;
  function load(location, media, cb) {
    const dev = devices.get(location); if (!dev) return cb && cb(new Error('device gone'));
    // Windows: the film and its subtitle file are named by this PC's address on the TV's own network,
    // which only now, with the TV's address in hand, can be told for certain (lan-hosts.js urlFacing).
    if (windows) {
      const facing = (url) => urlFacing(url, dev.host, os.networkInterfaces(), rules);
      media = Object.assign({}, media, { url: facing(media.url) }, media.subtitleUrl ? { subtitleUrl: facing(media.subtitleUrl) } : {});
    }
    current = dev;
    const gen = ++loadGen;
    const report = (e) => { if (gen === loadGen && current === dev) ev.emit('error', e); else dlog('[dlna] stale load failure not reported: ' + e.message); };
    const meta = didl(media.url, media.title, media.contentType, media.subtitleUrl, media.size, media.duration);
    dlog('[dlna] load "' + (media.title || '') + '" ct=' + media.contentType + ' url=' + String(media.url).slice(0, 90));
    dlog('[dlna] DIDL=' + meta);
    // D2 recovery ladder. An LG renderer that was left mid-session sticks in TRANSITIONING and
    // answers UPnP 701 "Transition not available" to everything — including the SetAVTransportURI
    // we are about to send — until something resets it. A plain Stop first clears the vast majority
    // of those, so always try it and ignore its result (a healthy renderer answers Stop happily,
    // and a wedged one times out, which is exactly the case we are recovering from). Only then load.
    soap(dev.avControl, AVT, 'Stop', { InstanceID: 0 }, () => setAndPlay());
    function setAndPlay() {
    soap(dev.avControl, AVT, 'SetAVTransportURI', { InstanceID: 0, CurrentURI: media.url, CurrentURIMetaData: meta }, (err, body) => {
      // The LG returns a SOAP fault (HTTP 500 body) when it can't recognise/accept the item — we used to
      // ignore it and report "casting" anyway. Detect it: surface the real reason + fall back to local.
      const fault = err ? err.message : soapFault(body);
      if (fault) {
        dlog('[dlna] SetAVTransportURI REJECTED: ' + fault);
        // 701 after the Stop above means the renderer is genuinely wedged, not that the file is bad.
        // Say so, because "TV rejected the file" sends the user hunting the wrong problem entirely.
        const wedged = /^701\b/.test(fault);
        report({ message: wedged
          ? 'The TV’s DLNA player is stuck and won’t accept new media. Stop playback on the TV, or restart it, then try again.'
          : 'TV rejected the file (' + fault + ')' });
        return cb && cb(new Error(fault));
      }
      soap(dev.avControl, AVT, 'Play', { InstanceID: 0, Speed: 1 }, (e2, body2) => {
        // Stopped (or moved to another TV) while this load was in flight: stop() already sent its
        // Stop and cleared `current`, so this Play landed AFTER it and the TV starts the film with
        // nothing left that can stop it — main ignores the late callback and resumes on the Mac, and
        // the film plays on both screens. Stop this device ourselves. (Not when `current` is this
        // same device again: that is a newer cast to the same TV, which this Stop would kill.)
        if (current !== dev) {
          dlog('[dlna] load superseded while in flight — stopping the TV it reached');
          return soap(dev.avControl, AVT, 'Stop', { InstanceID: 0 }, () => cb && cb(new Error('superseded')));
        }
        const f2 = e2 ? e2.message : soapFault(body2);
        if (f2) {
          // A Play that TIMED OUT has not necessarily failed. This LG regularly starts playing and
          // answers late, or never. Reporting failure here makes the orchestrator resume local
          // playback while the TV is already playing the same file, so it plays on BOTH screens at
          // once. Ask the renderer what it is actually doing before deciding. A genuine SOAP fault
          // (an errorCode, not a timeout) is still a real rejection and skips the grace check.
          const timedOut = !!(e2 && /timeout/i.test(e2.message || ''));
          const fail = (tstate) => {
            dlog('[dlna] Play REJECTED: ' + f2 + (tstate ? ' (TV state=' + tstate + ')' : ''));
            report({ message: 'TV could not start playback (' + f2 + ')' });
            cb && cb(new Error(f2));
          };
          if (!timedOut) return fail(null);
          dlog('[dlna] Play timed out — verifying what the TV is ACTUALLY doing before giving up');
          return setTimeout(() => transportState((tstate) => {
            // Stopped, or a newer cast went to this TV, during the wait: the state read here is that
            // cast's, not this one's, and this load's position must not be sent to it.
            if (gen !== loadGen || current !== dev) return cb && cb(new Error('superseded'));
            if (tstate && tstate !== 'STOPPED' && tstate !== 'NO_MEDIA_PRESENT') {
              dlog('[dlna] ...TV reports ' + tstate + ' — the cast DID start; treating as success');
              seekToStart(dev, media.startSec, gen);
              return cb && cb();
            }
            fail(tstate);
          }), Math.max(50, Math.round(2000 * TSCALE))); // scaled with the SOAP budgets, see TSCALE
        }
        dlog('[dlna] SetAVTransportURI + Play OK');
        seekToStart(dev, media.startSec, gen);
        cb && cb();
      });
    });
    }
  }
  // A cast from mid-film: the DIDL has no start offset a TV honours, so Play starts at 0:00 and a Seek
  // to the Mac's position follows. The LG answers 701 "Transition not available" to a Seek in the first
  // seconds while it is still TRANSITIONING, so a refused Seek is retried, a second apart, a few times.
  // Given up silently: main's dlnaStartGate then lets the TV's real clock through after 30 s.
  // Tied to the load (gen), not just the TV: after a Stop and a newer cast to the same TV, `current` is
  // that TV again, and a retry left over from the old cast sent the new film to the old film's position.
  const SEEK_TRIES = 8;
  function seekToStart(dev, startSec, gen, attempt = 1) {
    const stale = () => current !== dev || gen !== loadGen;
    if (!(startSec >= 2) || stale()) return;
    soap(dev.avControl, AVT, 'Seek', { InstanceID: 0, Unit: 'REL_TIME', Target: relTime(startSec) }, (err, body) => {
      const fault = err ? err.message : soapFault(body);
      if (!fault) return dlog('[dlna] start Seek to ' + relTime(startSec) + ' OK (try ' + attempt + ')');
      if (stale() || attempt >= SEEK_TRIES) return dlog('[dlna] start Seek to ' + relTime(startSec) + ' gave up: ' + fault);
      setTimeout(() => seekToStart(dev, startSec, gen, attempt + 1), Math.max(50, Math.round(1000 * TSCALE)));
    });
  }
  const withAv = (action, args) => { if (current) soap(current.avControl, AVT, action, Object.assign({ InstanceID: 0 }, args), () => {}); };
  function play() { withAv('Play', { Speed: 1 }); }
  function pause() { withAv('Pause', {}); }
  function stop() { withAv('Stop', {}); current = null; loadGen++; }
  function relTime(t) { // REL_TIME hh:mm:ss
    const s = Math.max(0, Math.floor(t)), hh = String(Math.floor(s / 3600)).padStart(2, '0'),
      mm = String(Math.floor(s % 3600 / 60)).padStart(2, '0'), ss = String(s % 60).padStart(2, '0');
    return hh + ':' + mm + ':' + ss;
  }
  function seek(t) { withAv('Seek', { Unit: 'REL_TIME', Target: relTime(t) }); }
  function setVolume(f) { if (current && current.rcControl) soap(current.rcControl, RCS, 'SetVolume', { InstanceID: 0, Channel: 'Master', DesiredVolume: Math.round(f * 100) }, () => {}); }
  const hmsToSec = (s) => { const m = /(\d+):(\d{2}):(\d{2})/.exec(s || ''); return m ? (+m[1] * 3600 + +m[2] * 60 + +m[3]) : 0; };
  // GetPositionInfo → elapsed/duration so the renderer's remote scrubber actually advances during
  // a DLNA cast (otherwise it sits frozen at 0:00 — the renderer already handles a 'status' event).
  function position(cb) {
    if (!current) return cb(null);
    soap(current.avControl, AVT, 'GetPositionInfo', { InstanceID: 0 }, (err, xml) => {
      if (err || !xml) return cb(null);
      cb({ cur: hmsToSec(tag(xml, 'RelTime')), dur: hmsToSec(tag(xml, 'TrackDuration')) });
    });
  }
  // GetTransportInfo → PLAYING/PAUSED_PLAYBACK/STOPPED/NO_MEDIA_PRESENT (drives play icon +
  // detects the user stopping playback on the TV itself).
  function transportState(cb) {
    if (!current) return cb(null);
    soap(current.avControl, AVT, 'GetTransportInfo', { InstanceID: 0 }, (err, xml) => {
      cb(err ? null : tag(xml, 'CurrentTransportState'));
    });
  }

  function teardown() { try { if (current) stop(); } catch (e) {} stopDiscovery(); current = null; } // stop the TV, not just discovery

  return { on: (e, fn) => ev.on(e, fn), startDiscovery, load, play, pause, stop, seek, setVolume, position, transportState, teardown, setManualHosts, discoveryState: health.snapshot };
};
