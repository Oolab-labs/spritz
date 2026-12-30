'use strict';

// Google Cast (Chromecast / Chromecast-built-in TVs) — main process.
// Implements the standard mDNS/eureka discovery + castv2 launch handshake.
//
// Discovery is two-pronged because LG webOS TVs (the target here) have Chromecast
// built-in but DO NOT run a _googlecast._tcp mDNS responder:
//   1. mDNS (_googlecast._tcp) — finds normal Chromecasts / Android TV / etc.
//   2. eureka HTTP probe on :8008/setup/eureka_info — the ONLY way an LG webOS TV
//      registers as a cast device. We sweep the local /24 (LG also ignores multicast
//      when asleep / behind a VPN that hijacks 224.0.0.251).
//
// Casting itself uses castv2-client → DefaultMediaReceiver, loading a LAN-reachable
// media URL (the same 0.0.0.0 LAN server used by AirPlay Slice 2). The TV streams it.

const EventEmitter = require('events');
const os = require('os');
const http = require('http');
const dgram = require('dgram');
const { ipv4 } = require('./ipc-validate'); // host values that reach a command line or socket
// Loaded on demand, not at startup. These three are the only non-builtin dependencies in the main
// process's start-up path, and none of them is needed unless the user actually casts: mDNS only
// when discovery runs, castv2-client only when a cast is loaded. Deferring them keeps them out of
// launch. (Deferring the MODULE from main.js wouldn't achieve this — main wires cast.on(...) at
// startup, which constructs it regardless — so the laziness has to live here.)
let multicastDns = null, dnsTxt = null, castv2 = null;
const mdnsLib = () => (multicastDns || (multicastDns = require('multicast-dns')));
const txtLib = () => (dnsTxt || (dnsTxt = require('dns-txt')()));
const castLib = () => (castv2 || (castv2 = require('castv2-client')));
const dropTrace = require('./cast-drop-trace');
const deviceProfile = require('./device-profile'); // one definition of what a receiver can decode
const { createDiscoveryHealth } = require('./discovery-health');
const { lanSubnets, urlFacing, parseHosts } = require('./lan-hosts'); // shared with dlna.js: same subnets, same manual-host rule

const { pollStatus } = require('./cast-poll');
// Connect, launch and load used to share one 12 s limit. A launch alone can take ~12 s on an LG, so it has its own.
const LAUNCH_TIMEOUT = 30000;

// `platform` is a parameter so that what differs on Windows can be tested on a Mac; main.js passes nothing.
module.exports = function createCast({ platform = process.platform } = {}) {
  const windows = platform === 'win32';
  // Which system's rules the helpers below are asked for: Windows', or the other (macOS and the Linux
  // the tests run on are one to them). Named outright rather than left to each helper's own default,
  // because this file is also run with a stand-in `process` that has no platform.
  const rules = windows ? 'win32' : 'darwin';
  // This computer's addresses on the home network, by the rule both sweeps share (lan-hosts.js).
  const lanAddresses = () => lanSubnets(os.networkInterfaces(), rules);
  const ev = new EventEmitter();
  const devices = new Map(); // host → { host, name }
  // The mDNS responders: one for the whole machine on macOS; on Windows one per LAN adapter (openMdns).
  let mdns = [], mdnsOn = '', timer = null, discovering = false;
  let discoveryGeneration = 0, earlyRetry = null;
  const discoveryRequests = new Set(), discoverySockets = new Map();
  const health = createDiscoveryHealth('cast', state => ev.emit('discovery', state), { setTimeout, clearTimeout });
  let client = null, player = null, connectedHost = null, lastStatus = null, reconnectTries = 0;
  let castGen = 0; // bumped on every load()/stop() — a superseded client's events/reconnect are ignored (Audit H3)

  function emitDevices() {
    health.found(devices.size);
    ev.emit('devices', [...devices.values()].map((d) => ({ id: 'cast-' + d.host, type: 'chromecast', host: d.host, name: d.name })));
  }
  function addDevice(host, name, caps) {
    if (!host || !name) return;
    const prev = devices.get(host);
    if (prev) { prev.seen = Date.now(); if (caps) prev.caps = caps; if (prev.name === name) return; } // refresh liveness/caps
    devices.set(host, { host, name, seen: Date.now(), caps: caps || (prev && prev.caps) || null });
    emitDevices();
  }
  // Receiver capability profile (for the LAN server's copy-vs-transcode decision). The Google Cast
  // media spec says 2015+ receivers decode HEVC Main10 (4K on 4K-capable units) and pass AC3/EAC3
  // through; webOS/Android-TV/Apple-TV-class TVs (e.g. the LG NANO80T6A) do the full set. Old 1080p
  // dongles (3rd-gen Chromecast) do H.264 only → conservative (transcode HEVC, AAC audio).
  // device-profile.js was written to be the one place that answers this, and this file never
  // adopted it — it kept its own copy of the same logic. The two agreed on the capability values
  // (proven identical across 420 name/model/4k_blocked combinations before the swap), but the copy
  // here produced a bare capability bag with no label, no id and no record of where the answer came
  // from. Anything that wants to remember a device across sessions needs exactly those, and without
  // them the device memory fell back to keying on an IP address.
  const capsFromMdns = (name, model) => deviceProfile.fromMdns(name, model);
  const capsFromEureka = (j) => deviceProfile.fromEureka(j);
  // Drop devices not seen for a while (powered off / left the network) — Chromecast/LG emit no
  // reliable goodbye, so evict by staleness on each sweep instead of lingering until app restart.
  function reapDevices() {
    const now = Date.now(); let changed = false;
    for (const [host, d] of devices) if (now - d.seen > 180000) { devices.delete(host); changed = true; }
    if (changed) emitDevices();
  }
  // Audio-only endpoints (Chromecast Audio, Nest/Home speakers, cast groups) can't show video —
  // don't offer them as a "TV". mDNS matches on its model (md) and friendly name; the eureka sweep
  // passes the model only (see probeEureka). (Nest Hub / Hub Max have screens → keep them.)
  const isAudioOnly = (name, model) => /chromecast audio|google home(?! hub)|nest (mini|audio)|cast group|soundbar/i.test((model || '') + ' ' + (name || ''));

  // LG's OWN discovery vector. An LG webOS TV answers an SSDP search for its second-screen
  // service reliably, and answers it fast — whereas its eureka endpoint can take ~4.4s from cold
  // and the /24 sweep may not reach the TV's address for seconds. Any responder to this ST is an
  // LG TV, so probe that exact host's eureka endpoint immediately: a targeted fast lane in front
  // of the brute-force sweep. Purely additive — the sweep still runs and still finds everything else.
  const LG_ST = 'urn:lge-com:service:webos-second-screen:1';
  // `adapter`: this computer's address on one network, Windows only. A search sent to everyone leaves
  // a Windows PC by one adapter alone, the one with the best route, and with Hyper-V, WSL, VirtualBox
  // or a VPN installed that is often a virtual one no TV is on. So there the search is sent once per
  // LAN adapter, from a socket bound to that adapter's address and told to send by it. macOS sends by
  // the network the machine is on, from one socket bound to no address, as it always has.
  function lgSsdpProbe(adapter) {
    const gen = discoveryGeneration;
    let sock = null;
    try { sock = dgram.createSocket({ type: 'udp4', reuseAddr: true }); } catch (e) { return; }
    const close = () => { clearTimeout(discoverySockets.get(sock)); discoverySockets.delete(sock); try { sock.close(); } catch (e) {} };
    sock.on('error', error => { if (gen === discoveryGeneration) health.error(error); close(); });
    sock.on('message', (msg, rinfo) => {
      if (gen !== discoveryGeneration || !discovering || !rinfo || !rinfo.address) return;
      probeEureka(rinfo.address, () => {}, true); // force: bypass the backoff, this is a live hit
    });
    const m = Buffer.from(['M-SEARCH * HTTP/1.1', 'HOST: 239.255.255.250:1900',
      'MAN: "ssdp:discover"', 'MX: 2', 'ST: ' + LG_ST, '', ''].join('\r\n'));
    const search = () => {
      try { sock.setBroadcast(true); } catch (e) {}
      try { sock.send(m, 0, m.length, 1900, '239.255.255.250'); } catch (e) {}
    };
    if (adapter) sock.bind(0, adapter, () => { try { sock.setMulticastInterface(adapter); } catch (e) {} search(); });
    else sock.bind(search);
    discoverySockets.set(sock, setTimeout(close, 5000));
  }

  // Wake-on-LAN. An LG with "Mobile TV On → Turn on via Wi-Fi" enabled wakes on a magic packet,
  // and a woken TV is the difference between casting and telling the user there are no devices.
  // We remember the MAC from the ARP table for hosts we have actually talked to, so this only ever
  // targets a TV this Mac has already seen — no blind broadcasting of arbitrary addresses.
  // Best-effort throughout: no MAC, no ARP entry, or a TV without the setting simply does nothing.
  function macFor(host, cb) {
    // `host` reaches a command line. Manual TV addresses come from Settings and discovery values
    // come off the network, so pin it to a dotted quad — otherwise a value like '-x' arrives at
    // arp as a flag rather than an address. execFile takes an array (no shell), so this is
    // argument-shape hygiene rather than injection, but the shape should still be what we claim.
    if (!ipv4(host)) return cb(null);
    try {
      if (windows) {
        // Another program there, other arguments, and an answer that reads differently: arp.js.
        const arp = require('./arp'), ask = arp.windowsArp(host);
        require('child_process').execFile(ask.file, ask.args, ask.options, (e, out) => cb(arp.macFromWindowsArp(out, host)));
        return;
      }
      require('child_process').execFile('/usr/sbin/arp', ['-n', host], { timeout: 2000 }, (e, out) => {
        const m = /([0-9a-f]{1,2}(?::[0-9a-f]{1,2}){5})/i.exec(String(out || ''));
        cb(m ? m[1] : null);
      });
    } catch (e) { cb(null); }
  }
  function wake(host, cb) {
    macFor(host, (mac) => {
      if (!mac) return cb && cb(false);
      const bytes = mac.split(':').map((h) => parseInt(h, 16));
      if (bytes.length !== 6 || bytes.some((b) => isNaN(b))) return cb && cb(false);
      const pkt = Buffer.alloc(102, 0xff); // 6 x 0xFF then the MAC repeated 16 times
      for (let i = 0; i < 16; i++) for (let j = 0; j < 6; j++) pkt[6 + i * 6 + j] = bytes[j];
      let sock = null;
      try { sock = dgram.createSocket('udp4'); } catch (e) { return cb && cb(false); }
      sock.on('error', () => { try { sock.close(); } catch (e) {} cb && cb(false); });
      sock.bind(() => {
        try { sock.setBroadcast(true); } catch (e) {}
        // Ports 9 and 7 are both conventional for WoL; send to the host and the broadcast address
        // because a sleeping TV may no longer answer ARP for its own unicast address.
        const bcast = host.replace(/\.\d+$/, '.255');
        let left = 4;
        const fin = () => { if (--left <= 0) { try { sock.close(); } catch (e) {} cb && cb(true); } };
        for (const dst of [host, bcast]) for (const port of [9, 7]) {
          try { sock.send(pkt, 0, pkt.length, port, dst, fin); } catch (e) { fin(); }
        }
      });
    });
  }

  // --- discovery ---
  function startDiscovery({ retry = false } = {}) {
    if (discovering && !retry) { emitDevices(); return; }
    if (retry) { stopDiscovery(); devices.clear(); lastProbe.clear(); }
    discovering = true;
    discoveryGeneration++;
    health.start();
    emitDevices();
    const gen = discoveryGeneration;
    openMdns();
    sweep(true);
    // fast lane: ask LG TVs to identify themselves (on Windows, by every LAN adapter: see lgSsdpProbe)
    const adapters = windows ? lanAddresses() : [];
    if (adapters.length) adapters.forEach((adapter) => lgSsdpProbe(adapter)); else lgSsdpProbe();
    // A cold TV can drop the very first probe entirely (observed: request 1 fails, request 2
    // succeeds once the service has woken). Without an early retry the next chance was the 60s
    // interval, so a TV that was merely asleep looked absent for a full minute. Retry once,
    // shortly after the first sweep has had time to time out, but only while nothing is found.
    earlyRetry = setTimeout(() => { if (gen === discoveryGeneration && discovering && !devices.size) sweep(); }, 10000);
    timer = setInterval(() => sweep(), 60000);
  }

  // Start listening for Chromecasts that announce themselves (mDNS).
  //
  // macOS: one responder, as the library makes it: it joins the group on every interface and sends by
  // the machine's own network.
  //
  // Windows: one per LAN adapter. Left to itself the library sends its question by "the default
  // interface", which on Windows is the adapter with the best route: with Hyper-V, WSL, VirtualBox or
  // a VPN installed, often a virtual one, and no Chromecast hears it. Each responder here is told its
  // adapter (it joins the group there and sends by it) and stays bound to no address in particular,
  // so the answers, which are sent to the group, reach it. A PC with no LAN adapter to name gets the
  // one responder, as on macOS.
  function openMdns() {
    const gen = discoveryGeneration;
    const adapters = windows ? lanAddresses() : [];
    mdnsOn = adapters.join(',');
    const open = (options) => {
      const m = options ? mdnsLib()(options) : mdnsLib()();
      mdns.push(m);
      m.on('error', error => { if (gen === discoveryGeneration) health.error(error); });
      m.on('response', pkt => { if (gen === discoveryGeneration && discovering) onMdns(pkt); });
    };
    try {
      if (adapters.length) adapters.forEach((adapter) => open({ interface: adapter, bind: '0.0.0.0' }));
      else open();
    } catch (e) { health.error(e); }
  }
  function closeMdns() {
    for (const m of mdns) { try { m.destroy(); } catch (e) {} }
    mdns = [];
  }

  function onMdns(pkt) {
    // This runs synchronously inside the UDP datagram handler, so ANY throw here becomes an uncaught
    // exception that crashes the whole main process. Some LAN devices send malformed/non-Buffer TXT
    // records; dns-txt's buffer-indexof then throws "buffer is not a buffer". Guard everything.
    try {
      const answers = (pkt.answers || []).concat(pkt.additionals || []);
      if (!answers.some((r) => r.type === 'PTR' && r.name === '_googlecast._tcp.local')) return;
      let host = null, name = null, model = null;
      for (const r of answers) {
        if (r.type === 'A' && r.data) host = r.data;
        if (r.type === 'TXT' && r.data != null) {
          // r.data may be a Buffer, an array of Buffers, or junk. dns-txt only accepts a Buffer.
          let buf = r.data;
          if (Array.isArray(buf)) { try { buf = Buffer.concat(buf.filter(Buffer.isBuffer)); } catch (e) { buf = null; } }
          if (Buffer.isBuffer(buf)) {
            try { const t = txtLib().decode(buf); if (t) { if (t.fn) name = t.fn; if (t.md) model = t.md; } } catch (e) {}
          }
        }
      }
      if (isAudioOnly(name, model)) return; // skip speakers / cast groups — they can't show video
      addDevice(host, name, capsFromMdns(name, model));
    } catch (e) { /* malformed mDNS packet — ignore, never crash discovery */ }
  }

  // User-entered TV addresses (Settings). These are probed alongside normal discovery, never
  // instead of it — discovery is best-effort by nature (multicast can be filtered, a TV's discovery
  // service sleeps, macOS can deny local-network access silently), so a directly-addressable
  // fallback is what makes casting recoverable.
  let userHosts = [];
  function setManualHosts(csv) { userHosts = parseHosts(csv); }

  // Windows does not say that an address is unused: the connection just never opens. Each one held its place for the
  // whole 8 s below, and a Chromecast at .67 took 32 s to appear, one at .250 two minutes. So the first look (`quick`)
  // gives up on a connection that has not OPENED in this long, and asks more addresses at a time. A TV that opens it
  // and then answers slowly keeps the 8 s, and the later sweeps wait in full, for one that is slow to wake.
  const QUICK_CONNECT_MS = 2500;
  function sweep(quick) {
    const gen = discoveryGeneration;
    // Windows: the responders were opened on the adapters of that moment. A PC that has since joined
    // another network (a laptop taken elsewhere, Wi-Fi after Ethernet) gets new ones on the new adapters.
    if (windows && discovering && lanAddresses().join(',') !== mdnsOn) { closeMdns(); openMdns(); }
    // mDNS query (catches standard Chromecasts)
    for (const m of mdns) { try { m.query({ questions: [{ name: '_googlecast._tcp.local', type: 'PTR' }] }); } catch (e) {} }
    // eureka /24 sweep (catches LG webOS + Chromecast-built-in TVs) + any manual hosts
    // A Set, and every local address excluded: with Wi-Fi and Ethernet both up on one /24 (a docked
    // MacBook), expanding each NIC separately probed the whole subnet twice per sweep, including
    // the Mac's other IP, and probeEureka only skips hosts that already answered.
    const ips = lanAddresses(), self = new Set(ips);
    const hostSet = new Set(userHosts);
    for (const ip of ips) {
      const base = ip.replace(/\.\d+$/, '.');
      for (let n = 1; n <= 254; n++) { const h = base + n; if (!self.has(h)) hostSet.add(h); }
    }
    const hosts = [...hostSet];
    let idx = 0;
    const MAXC = windows ? 48 : 16, connectMs = windows && quick ? QUICK_CONNECT_MS : 0;
    const pump = () => { if (discovering && gen === discoveryGeneration && idx < hosts.length) probeEureka(hosts[idx++], pump, false, connectMs); };
    for (let c = 0; c < MAXC && c < hosts.length; c++) pump();
    reapDevices(); // evict TVs that have gone away
  }

  // Don't hammer a TV we already know about: the LG's eureka server stops answering entirely
  // after a few probes in quick succession and needs a rest before it responds again. Re-probing
  // a known host is only a liveness refresh, so it can safely wait.
  const lastProbe = new Map();
  function probeEureka(host, done, force, connectMs) {
    const gen = discoveryGeneration;
    let settled = false;
    let opening = null;
    const finish = () => { if (settled) return; settled = true; clearTimeout(opening); discoveryRequests.delete(req); if (gen === discoveryGeneration && discovering) done(); };
    const now = Date.now();
    if (!force && devices.has(host) && now - (lastProbe.get(host) || 0) < 20000) return done();
    lastProbe.set(host, now);
    // The 2s timeout this used to carry could never see an LG webOS TV. Measured on a NANO80T6A:
    // the FIRST eureka request after the service has been idle takes ~4.4s (and sometimes fails
    // outright), after which the service is warm and answers in ~27ms. A 2s budget therefore
    // times out on every cold probe — which is exactly why the device list sat on
    // "Searching for TVs…" forever. Costs little on a sweep: unused addresses fail fast
    // (no ARP -> EHOSTUNREACH, or an immediate RST); only genuinely silent hosts wait it out.
    const req = http.get({ host, port: 8008, path: '/setup/eureka_info?options=detail', timeout: 8000 }, (res) => {
      if (gen !== discoveryGeneration || !discovering) { res.destroy(); return; }
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => {
        // Google speakers answer eureka_info too, and devices are keyed by host, so without this
        // check the sweep re-adds a speaker the mDNS path just skipped. Check the reported model
        // only, never the friendly name: a video Chromecast its owner called "Living Room Soundbar"
        // must stay castable. A skipped speaker still counts as a reply and still pumps the sweep.
        if (gen === discoveryGeneration && discovering) {
          health.reply();
          try {
            const j = JSON.parse(body), info = (j && j.device_info) || {};
            if (j && j.name && !isAudioOnly('', info.model_name || info.product_name)) addDevice(host, String(j.name), capsFromEureka(j));
          } catch (e) {}
        }
        finish();
      });
    });
    discoveryRequests.add(req);
    req.on('error', error => { if (gen === discoveryGeneration && discovering) health.error(error); finish(); });
    const giveUp = () => { if (gen === discoveryGeneration && discovering) health.error({ code: 'ETIMEDOUT' }); req.destroy(); finish(); };
    req.on('timeout', giveUp);
    if (connectMs) req.on('socket', (s) => {
      if (!s.connecting) return;
      opening = setTimeout(giveUp, connectMs);
      s.once('connect', () => clearTimeout(opening));
    });
  }

  function stopDiscovery() {
    discovering = false;
    discoveryGeneration++;
    health.stop(); clearTimeout(earlyRetry); earlyRetry = null;
    for (const req of discoveryRequests) req.destroy(); discoveryRequests.clear();
    for (const [sock, timeout] of discoverySockets) { clearTimeout(timeout); try { sock.close(); } catch (e) {} } discoverySockets.clear();
    if (timer) { clearInterval(timer); timer = null; }
    closeMdns();
  }

  // --- casting (castv2-client → DefaultMediaReceiver) ---
  // Last NON-EMPTY track list. The receiver emits frequent currentTime-only status frames with no
  // `media` block; reading tracks straight from those momentarily empties the menus and can make
  // setTrack send an empty activeTrackIds. Cache the list; keep reading activeTrackIds live.
  let lastTracks = [];
  let endedEmitted = false; // per-item, reset on every LOAD (a reused session must re-arm it)
  // castv2-client's LOAD_FAILED path calls back with a bare Error and NO status object, so reading
  // detailedErrorCode off the load callback yields null every time. The code does arrive, just
  // separately: the receiver broadcasts an error MEDIA_STATUS frame. Capture it there.
  let lastErrCode = null, activeContentId = null;
  function noteTracks(s) { if (s && s.media && Array.isArray(s.media.tracks) && s.media.tracks.length) lastTracks = s.media.tracks; }
  // A receiver reports its position only when something CHANGES, so a long uninterrupted stretch of
  // playback is silent: measured on an LG, status frames stopped 16 s into a 60 s film while it kept
  // playing, which froze the progress bar and left recovery and the resume marker with a stale
  // position. Ask for it. The reply arrives as an ordinary status frame, through the same handler.
  const STATUS_POLL_MS = 3000;
  let statusTimer = null;
  function stopStatusPoll() { if (statusTimer) { clearInterval(statusTimer); statusTimer = null; } }
  function startStatusPoll(p) {
    stopStatusPoll();
    statusTimer = setInterval(() => {
      if (p !== player) return stopStatusPoll(); // superseded: this timer belongs to a retired session
      pollStatus(p); // never throws, never leaves a listener behind (see cast-poll.js)
    }, STATUS_POLL_MS);
    if (statusTimer.unref) statusTimer.unref();
  }
  // Is the control connection still open? The TV can close it cleanly, and when it does castv2 nulls
  // its socket and castv2-client's PlatformSender drops its inner client — and neither emits anything
  // on the object held here (senders/platform.js onclose). Measured on an LG webOS TV: the next seek
  // reused the dead pair, p.load threw "Cannot read properties of null (reading 'send')" as an
  // uncaught exception, and the TV sat frozen on the old stream until the 30 s load timeout.
  const connectionAlive = (c) => !!(c && c.client && c.client.socket);
  // The latest load, so a connection that dies under it can be recovered with what is playing NOW. A
  // reused session outlives the load that opened it, so that load's closure would recover old media.
  let current = null; // { myGen, host, media, settled, fail }
  // What the live connection did last, for the log when the TV drops it (cast-drop-trace.js), and when
  // recent drops happened. cast.js resets reconnectTries on every successful load, so that counter read
  // 0 at every drop of a TV that dropped six times; this one counts drops in a rolling minute instead.
  let trace = null;
  let dropTimes = [];
  const DROP_WINDOW_MS = 60000;

  function teardownClient() {
    stopStatusPoll();
    const retiredPlayer = player, retiredClient = client;
    client = null; player = null; connectedHost = null; lastStatus = null; lastTracks = []; activeContentId = null; trace = null;
    try { if (retiredPlayer) retiredPlayer.removeAllListeners(); } catch (e) {}
    try { if (retiredClient) { retiredClient.removeAllListeners(); retiredClient.close(); } } catch (e) {}
  }

  // load(host, media, cb) — media = { url, title, contentType, currentTime, subs:[{url,lang,name}] }
  // subs are sideloaded WebVTT text tracks (extracted by the LAN server) → selectable on the TV.
  // _isReconnect: internal — a silent live-drop retry (don't reset the retry budget).
  function load(host, media, cb, _isReconnect) {
    // Windows: the film and its subtitles are named by this PC's address on the TV's own network, which
    // only now, with the TV's address in hand, can be told for certain (lan-hosts.js urlFacing).
    if (windows) {
      const facing = (url) => urlFacing(url, host, os.networkInterfaces(), rules);
      media = Object.assign({}, media, { url: facing(media.url) },
        Array.isArray(media.subs) ? { subs: media.subs.map((s) => (s && typeof s.url === 'string' ? Object.assign({}, s, { url: facing(s.url) }) : s)) } : {});
    }
    const myGen = ++castGen;            // this attempt's identity; anything newer supersedes it
    if (!_isReconnect) reconnectTries = 0; // a fresh user cast gets a fresh retry budget (Audit H3)
    const hls = /vnd\.apple\.mpegurl|m3u8/i.test(media.contentType || '') || /\.m3u8(\?|#|$)/i.test(media.url || '');
    let settled = false;
    let to = null;
    let _wokeOnce = false; // one wake-and-retry per load attempt
    const done = (e, s) => { if (settled) return; settled = true; if (current && current.myGen === myGen) current.settled = true; clearTimeout(to); cb && cb(e, s); };
    current = { myGen, host, media, settled: false, fail: (e) => failConnection(e), settle: (e) => done(e) };

    // Build the LOAD payload. Split out so the fast path below can reuse it verbatim.
    const mediaInfo = () => {
      const info = {
        contentId: media.url,
        contentType: media.contentType || 'video/mp4',
        // A live HLS EVENT playlist (omit_endlist, grows as ffmpeg encodes) is not a finite
        // buffered stream — BUFFERED + a non-zero currentTime makes the receiver seek past
        // available media and the load fails. LIVE starting at 0 is correct for our HLS.
        streamType: hls ? 'LIVE' : 'BUFFERED',
        metadata: { type: 0, metadataType: 0, title: media.title || '' }
      };
      // For HLS the master playlist already carries the subtitle renditions (the receiver
      // exposes them as TEXT tracks itself) — sideloading would duplicate them. Only sideload
      // for non-HLS (direct MP4) casts, where there's no playlist to carry subtitle tracks.
      const subs = !hls && Array.isArray(media.subs) ? media.subs : [];
      if (subs.length) {
        info.tracks = subs.map((s, i) => ({
          trackId: 1000 + i, type: 'TEXT', subtype: 'SUBTITLES',
          trackContentId: s.url, trackContentType: 'text/vtt',
          language: s.lang || 'und', name: s.name || s.lang || ('Subtitle ' + (i + 1))
        }));
        info.textTrackStyle = { backgroundColor: '#00000000', foregroundColor: '#FFFFFFFF', edgeType: 'OUTLINE', edgeColor: '#000000FF' };
      }
      return info;
    };

    // Issue the LOAD on a media player. onStale (fast path only) lets a reused-but-dead session
    // fall back to a full handshake instead of surfacing the failure to the user.
    const sendLoad = (p, onStale) => {
      activeContentId = media.url;
      lastStatus = null; lastTracks = [];
      endedEmitted = false; // a new item on a reused session must be able to report FINISHED again
      lastErrCode = null;   // this item's code only
      let loadCompleted = false;
      // A live pipe starts AT the position the viewer asked for (the server seeks before it streams), so
      // the receiver's own clock starts at zero. Asking it to seek to the film time as well sent the LG
      // looking for a point the stream does not have yet. The app adds the stream's origin back.
      const onLoaded = (e2, status) => {
        if (myGen !== castGen || loadCompleted) return; // superseded or duplicate completion
        loadCompleted = true;
        if (e2 && onStale) return onStale(e2);
        if (e2) {
          // Surface the CAF detailedErrorCode so the orchestrator can branch: 104 MEDIA_SRC_NOT_SUPPORTED
          // / 102 MEDIA_DECODE / 110 SOURCE_BUFFER_FAILURE → container/codec escalation; 103 MEDIA_NETWORK
          // → LAN URL problem, not the codec. The error MEDIA_STATUS frame carrying the code can land
          // just after this callback, so allow a short grace period rather than reporting a null code.
          return setTimeout(() => {
            if (myGen !== castGen) return;
            const code = (status && status.detailedErrorCode) || lastErrCode || null;
            if (code != null) e2.detailedErrorCode = code;
            ev.emit('error', { message: e2.message, code });
            if (myGen !== castGen) return;
            done(e2, status);
          }, 500);
        }
        if (status) { lastStatus = status; noteTracks(status); reconnectTries = 0; ev.emit('status', status); } // fresh session → reset retries
        if (myGen !== castGen) return;
        done(e2, status);
      };
      // A connection can die between the liveness check and the send. Then castv2 throws from inside
      // load() rather than answering, and that must become a reconnect, not an uncaught exception.
      try {
        p.load(mediaInfo(), { autoplay: !media.paused, currentTime: (hls || media.livePipe) ? 0 : (media.currentTime || 0) }, onLoaded);
      } catch (e) {
        if (myGen !== castGen || loadCompleted) return;
        loadCompleted = true;
        if (onStale) return onStale(e);
        failConnection(e);
      }
    };

    // FAST PATH — the receiver is already connected and running DefaultMediaReceiver for this host.
    // recastMkv() comes through here on every seek / audio-language change / burn toggle / subDelay
    // nudge; tearing the socket down and re-running connect+launch each time costs seconds of
    // handshake against a session that is already exactly where we want it. Just LOAD the new item.
    if (!_isReconnect && client && player && connectedHost === host && connectionAlive(client)) {
      const p = player;
      to = setTimeout(() => { if (myGen !== castGen) return; ev.emit('error', { message: 'Chromecast load timed out' }); done(new Error('load timeout')); }, 30000);
      sendLoad(p, () => {
        // Looked alive but the receiver rejected the LOAD — treat as stale and do the full
        // handshake once. settled is still false, so the retry owns the callback.
        clearTimeout(to);
        if (myGen === castGen) fullConnect();
      });
      return;
    }
    fullConnect();

    function failConnection(error) {
      teardownClient();
      if (myGen !== castGen) return;
      ev.emit('error', { message: String(error && error.message || error) });
      if (myGen !== castGen) return;
      done(error);
    }

    function fullConnect() {
    if (myGen !== castGen) return;
    teardownClient();
    if (myGen !== castGen) return;
    const { Client } = castLib();
    const c = client = new Client();
    const startedAt = Date.now();
    ev.emit('connect-step', { step: 'connecting', host, ms: 0 });
    // Connect timeout: castv2's connect callback never fires for an unreachable TV — without
    // this the UI hangs in "connecting" forever and chromecasting state is never reset.
    to = setTimeout(() => {
      if (myGen !== castGen) return;
      // A TV discovered a minute ago can be asleep by the time the user picks it. Before giving up,
      // send it a magic packet and try once more — if "Mobile TV On" is enabled this turns a dead
      // cast into a working one, and if it isn't, we've lost one retry and report the same error.
      if (!_wokeOnce) {
        _wokeOnce = true;
        teardownClient();
        if (myGen !== castGen) return;
        return wake(host, () => setTimeout(() => { if (myGen === castGen) fullConnect(); }, 4000));
      }
      failConnection(new Error('Chromecast connect timed out'));
    }, 12000);
    c.on('error', (e) => {
      if (myGen !== castGen) { clearTimeout(to); try { c.removeAllListeners(); c.close(); } catch (x) {} return; } // superseded client — ignore
      // Said out loud with what the connection did last: 'Device timeout' here is castv2-client's
      // missed keep-alive, which reads very differently from the TV closing the socket itself.
      ev.emit('connection-error', { message: String((e && e.message) || e), during: settled ? 'playback' : 'a load', trace: (c === client && trace) ? trace.summary() : null });
      // If a LIVE session drops (Wi-Fi blip, TV screensaver killing the socket), silently
      // reconnect at the last known position before surfacing an error and bouncing to local.
      if (settled && reconnectTries < 2) {
        reconnectTries++;
        const at = (lastStatus && lastStatus.currentTime) || media.currentTime || 0;
        teardownClient();
        if (myGen !== castGen) return;
        // A non-seekable MKV pipe can't be resumed by re-GETting the same URL — that restarts the ffmpeg
        // from the ORIGINAL start (the receiver can't seek a live pipe) and 404s if the token was
        // superseded. Ask the orchestrator to re-cast a fresh stream from the live position; seekable
        // (direct MP4) and HLS sources can re-load their URL directly.
        // Keyed on what the stream IS, not what it is called. This tested for the Matroska MIME, so
        // moving the container to fragmented MP4 would have quietly disabled reconnect: the stream is
        // just as unseekable, and the breakage would have surfaced much later as a Wi-Fi blip
        // restarting the film from the beginning. The MIME test remains as a fallback for any caller
        // not yet taught to declare it.
        if (media.livePipe || /x-matroska/i.test(media.contentType || '')) { ev.emit('reconnect', { at }); return; }
        setTimeout(() => { if (myGen === castGen) load(host, Object.assign({}, media, { currentTime: at }), () => {}, true); }, 1500); // skip if superseded/stopped
        return;
      }
      failConnection(e);
    });
    c.connect(host, () => {
      if (myGen !== castGen) { clearTimeout(to); try { c.removeAllListeners(); c.close(); } catch (x) {} return; } // a newer load/stop won — abandon
      // The TV answered, so it is not asleep: the 12 s connect limit and its wake-and-retry no longer
      // apply. Launching the Cast app can take that long by itself (11.9 s on the LG switching from the
      // Spritz Receiver app, 2026-12-17), and tearing the connection down mid-launch failed the cast
      // twice over ~28 s. The launch and load get their own limit, the same as a LOAD on a live session.
      clearTimeout(to);
      to = setTimeout(() => { if (myGen === castGen) failConnection(new Error('Chromecast app launch timed out')); }, LAUNCH_TIMEOUT);
      ev.emit('connect-step', { step: 'connected', host, ms: Date.now() - startedAt });
      connectedHost = host;
      // The TV closing the socket reaches only castv2's own client. Our teardown nulls `client` before
      // it closes anything, so `c !== client` there means we closed it ourselves.
      const socketClient = c.client;
      trace = dropTrace.attach(socketClient);
      if (socketClient && typeof socketClient.once === 'function') socketClient.once('close', () => { if (c === client) connectionDropped(); });
      c.launch(castLib().DefaultMediaReceiver, (err, p) => {
        if (myGen !== castGen) { clearTimeout(to); try { c.removeAllListeners(); c.close(); } catch (x) {} return; }
        if (err) { ev.emit('error', { message: err.message }); return done(err); }
        ev.emit('connect-step', { step: 'launched', host, ms: Date.now() - startedAt });
        player = p;
        startStatusPoll(p);
        // The TV closed the Cast app: Home on the remote, another input, or another phone casting.
        // castv2-client reports the receiver's CLOSE as 'close' on the player, and nothing else fires
        // — the platform heartbeat keeps the socket itself alive — so without this the cast screen
        // waits on a clock that will never move again. Our own teardown removes this listener before
        // it closes anything, so only the TV's close reaches here.
        p.on('close', () => {
          if (p !== player) return;
          const at = (lastStatus && Number.isFinite(lastStatus.currentTime)) ? lastStatus.currentTime : null;
          teardownClient();
          ev.emit('receiver-closed', { at });
        });
        p.on('status', (s) => {
          // Guard on identity, NOT on the generation this closure was created with: a reused
          // session (fast path) outlives its original load, so a captured myGen would go stale
          // and silently drop every status frame. teardownClient() detaches superseded players.
          if (p !== player) return;
          if (s && s.media && s.media.contentId != null && activeContentId != null && s.media.contentId !== activeContentId) return;
          if (s && s.detailedErrorCode != null) lastErrCode = s.detailedErrorCode;
          if (s) { lastStatus = s; noteTracks(s); }
          const statusGeneration = castGen;
          ev.emit('status', s);
          if (p !== player || statusGeneration !== castGen) return;
          // Media played to the end: the receiver reports IDLE with idleReason FINISHED. Surface it once
          // so the app can clear the resume marker + leave the wedged last frame. (Audit M5)
          if (s && s.playerState === 'IDLE' && s.idleReason === 'FINISHED' && !endedEmitted) { endedEmitted = true; ev.emit('ended'); }
        });
        sendLoad(p);
      });
    });
    }
  }

  // The TV closed the control connection with no error. While a load is still waiting, it fails over
  // to the load's own error path. Once the cast is playing, it is a dropped connection like any other:
  // the same bounded silent reconnect at the last position as the 'error' handler in fullConnect.
  function connectionDropped() {
    const cur = current;
    const at = (lastStatus && Number.isFinite(lastStatus.currentTime)) ? lastStatus.currentTime : null;
    // Said out loud: why the TV drops this connection is not known yet, and only a log will tell.
    const now = Date.now();
    dropTimes = dropTimes.filter((t) => now - t < DROP_WINDOW_MS);
    dropTimes.push(now);
    ev.emit('connection-closed', {
      at, during: !cur || cur.myGen !== castGen ? 'a superseded load' : cur.settled ? 'playback' : 'a load',
      retries: reconnectTries, drops: dropTimes.length, trace: trace ? trace.summary() : null,
    });
    if (!cur || cur.myGen !== castGen) { teardownClient(); return; }
    // Mid-LOAD on the live pipe. Measured on the LG: the TV had already fetched the new stream when it
    // closed the connection, so failing the load sent a film that was playing back to the Mac. Tell the
    // waiting caller it is reconnecting (not failed) and reconnect at the position this load was taking
    // the TV to. The app bounds how often this can happen (main.js mkvReconnects).
    if (!cur.settled && cur.media.livePipe && reconnectTries < 2) {
      reconnectTries++;
      teardownClient();
      const e = new Error('the TV closed the Cast connection; reconnecting');
      e.reconnecting = true;
      cur.settle(e);
      ev.emit('reconnect', { at: cur.media.currentTime || 0, duringLoad: true });
      return;
    }
    if (!cur.settled) return cur.fail(new Error('the TV closed the Cast connection'));
    if (reconnectTries >= 2) {
      teardownClient();
      ev.emit('error', { message: 'Cast connection lost.' });
      return;
    }
    reconnectTries++;
    const pos = at != null ? at : (cur.media.currentTime || 0);
    teardownClient();
    if (cur.media.livePipe || /x-matroska/i.test(cur.media.contentType || '')) { ev.emit('reconnect', { at: pos }); return; }
    setTimeout(() => { if (cur.myGen === castGen) load(cur.host, Object.assign({}, cur.media, { currentTime: pos }), () => {}, true); }, 1500);
  }

  // --- track selection (Chromecast EDIT_TRACKS_INFO) ---
  // The receiver reports embedded tracks in status.media.tracks; activeTrackIds is a
  // single list holding BOTH the active audio and the active text track id.
  function trackName(t) { return t.name || t.language || (t.type === 'TEXT' ? 'Subtitle ' : 'Audio ') + t.trackId; }
  function tracks() {
    const all = lastTracks || []; // cached list (survives currentTime-only frames)
    const active = (lastStatus && lastStatus.activeTrackIds) || [];
    const pick = (type) => all.filter((t) => t.type === type)
      .map((t) => ({ id: t.trackId, name: trackName(t), selected: active.indexOf(t.trackId) >= 0 }));
    return { audio: pick('AUDIO'), subs: pick('TEXT') };
  }
  // setTrack('audio'|'subs', trackId) — trackId -1 = subtitles off
  function setTrack(kind, id) {
    if (!player || (kind !== 'audio' && kind !== 'subs') || !Number.isSafeInteger(id) || id < -1 || (kind === 'audio' && id < 0)) return;
    const all = lastTracks || [];
    if (!all.length) {
      // Receiver never echoed a track list (sideloaded-only — e.g. the single-MKV transport's subs).
      // Drive activeTrackIds directly: one sub track on, or [] = off. The MKV transport has no separate
      // cast audio track (audio is muxed), so there's no other active id to preserve. (Subtitle fix.)
      const next = id >= 0 ? [id] : [];
      try { player.media.sessionRequest({ type: 'EDIT_TRACKS_INFO', activeTrackIds: next }, () => {}); } catch (e) {}
      return;
    }
    const groupType = kind === 'subs' ? 'TEXT' : 'AUDIO';
    const groupIds = all.filter((t) => t.type === groupType).map((t) => t.trackId);
    if (id >= 0 && !groupIds.includes(id)) return;
    let next = ((lastStatus && lastStatus.activeTrackIds) || []).filter((x) => groupIds.indexOf(x) < 0);
    if (id >= 0) next.push(id);
    try { player.media.sessionRequest({ type: 'EDIT_TRACKS_INFO', activeTrackIds: next }, () => {}); } catch (e) {}
  }

  const withPlayer = (fn) => { try { if (player) fn(player); } catch (e) {} };
  function play()  { withPlayer((p) => p.play(() => {})); }
  function pause() { withPlayer((p) => p.pause(() => {})); }
  function seek(t) { withPlayer((p) => p.seek(t, () => {})); }
  function stop()  { castGen++; withPlayer((p) => p.stop(() => {})); teardownClient(); } // invalidate any pending reconnect
  function setVolume(f) { try { if (client) client.setVolume({ level: f }, () => {}); } catch (e) {} }

  function teardown() { castGen++; stopDiscovery(); teardownClient(); } // invalidate any pending reconnect

  return {
    on: (e, fn) => ev.on(e, fn),
    refresh: () => { if (player) pollStatus(player); }, // ask the TV now, not at the next poll
    startDiscovery, load, play, pause, seek, stop, setVolume, teardown, setManualHosts,
    tracks, setTrack, connectedHost: () => connectedHost,
    capsFor: (host) => { const d = devices.get(host); return d ? d.caps : null; },
    discoveryState: health.snapshot
  };
};
