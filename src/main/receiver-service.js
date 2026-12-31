'use strict';

// The Spritz Receiver, as the application sees it.
//
// Everything below this is proven and hardware-tested (commit 18f46c9): ws-frame, receiver-protocol,
// receiver-hub, receiver-registry, receiver-session. This module CALLS them; it does not reimplement
// any part of them. In particular it does not decide whether to load media — `shouldLoad()` is the
// single authority for that, and this file's job at the critical moment is to hand it FACTS.
//
// What it owns:
//   - registry lifecycle (load at start, save on change, save at stop)
//   - hub lifecycle (attach once to lanserver's HTTP server, tear down cleanly)
//   - live session state, so the UI can show what each television is doing
//   - turning a playback plan into a LOAD, or deciding — via shouldLoad — not to
//
// What it deliberately does not own: media analysis, playlists, codecs, or where a film should
// start. Those arrive as inputs.

const { EventEmitter } = require('events');
const http = require('http');
const os = require('os');
const net = require('net');
const createReceiverHub = require('./receiver-hub');
const proto = require('./receiver-protocol');
const R = require('./receiver-registry');
const store = require('./receiver-store');
const targets = require('./receiver-targets');
const subLanguage = require('./receiver-sub-language');
const { shouldLoad } = require('./receiver-session');
const { displayTitle } = require('./receiver-last');
const episodeList = require('./receiver-episodes');

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// These facts describe one presentation and must become empty together. Keeping any of them after
// the receiver says it holds no media makes the public snapshot combine a current idle state with
// identity, timing or buffering facts from a presentation that no longer exists.
function clearPlayback(s) {
  Object.assign(s, {
    mediaId: null,
    epoch: null,
    currentTime: null,
    durationSec: null,
    tracks: null, trackMediaId: null, trackEpoch: null
  });
}

// The well-known port a television probes to find Spritz.
//
// lanserver listens on an EPHEMERAL port by design, which a receiver sweeping the LAN cannot guess.
// So one small fixed-port beacon answers "Spritz is here, and the control channel is on port N", and
// everything real continues to happen on lanserver's port. The alternative — pinning lanserver to a
// fixed port — would change behaviour for every existing cast path to solve a problem only the
// receiver has.
//
// 7737 is CHOSEN, not inherited from the first spike's 8099. It is outside macOS's ephemeral range
// (49152-65535), so the kernel will not hand it to something else first, and it is not one of the
// common development ports (3000/5000/8000/8080/8099) — a beacon that lost its port to another
// process would log a line nobody reads, and discovery would silently stop working.
const BEACON_PORT = 7737;
// Between tries when that port is taken, most likely by the previous copy of Spritz still closing.
const BEACON_RETRY_MS = 5000;

// How long a TV that dropped off mid-film (switched off, off the Wi-Fi: no close frame) may take to come back
// before it is lost contact and the Mac takes the film back. The outage is waited out on purpose — a TV that
// returns resumes — but it was waited out forever: "casting" with a frozen clock until the viewer pressed Stop.
const LOST_AFTER_MS = 2 * 60 * 1000;
// Which Spritz this is: the version in the app's own package.json, which is what Electron's app.getVersion() reads.
// Said to a TV that has proved itself (receiver-hub.js), with the TV app this Spritz was released with.
function ownVersion() { try { return String(require('../../package.json').version || '') || null; } catch (e) { return null; } }
function createReceiverService({ storePath, lan, onLog, now, beaconPort, onSelectTrack, macName, lastWatched, lastPictures, lastStills, stills = (lan && lan.stills) || null, lostAfterMs = LOST_AFTER_MS, beaconRetryMs = BEACON_RETRY_MS, aliveMs, appVersion = ownVersion() } = {}) {
  const clock = now || (() => Date.now());
  const lostTimers = new Map(); // receiverId -> timer, while a TV holding the film is away
  const cancelLost = (id) => { const t = lostTimers.get(id); if (t) { clearTimeout(t); lostTimers.delete(id); } };
  const log = (m) => { try { if (onLog) onLog('receiver: ' + m); } catch (e) {} };
  const viewing = require('./receiver-viewing-log').create({ log, clock });
  const ev = new EventEmitter();

  let registry = R.emptyRegistry();
  let storeWriteBlocked = false;
  let hub = null;
  let detach = null;         // unsubscribes from lanserver's server announcements
  let started = false;
  let attachedTo = null;     // the http.Server the hub is currently bound to
  let upgradeHandler = null; // our listener on that server, so stop() can remove it
  let beacon = null;         // the fixed-port discovery responder
  let beaconRetry = null;    // its next try, after the port was taken

  function detachUpgrade() {
    if (attachedTo && upgradeHandler) {
      try { attachedTo.removeListener('upgrade', upgradeHandler); } catch (e) {}
    }
    upgradeHandler = null;
    attachedTo = null;
  }

  // What each live connection is doing. Kept HERE rather than in the hub because it is application
  // state — the hub's job ends at "a trusted message arrived". Whether a connection is TRUSTED is
  // not kept here: the hub is the authority (hub.isAuthenticated), and a copy has diverged twice —
  // a just-paired TV showed 'offline' (the hub reports pairing as `paired`), and a revoked socket,
  // which the hub leaves open, still looked trusted here.
  const sessions = new Map();   // sessionId -> { receiverId, state, mediaId, currentTime, ... }
  const trusted = (sessionId) => !!hub && hub.isAuthenticated(sessionId);

  // What the application currently wants played, per receiver. This is the DESIRE; what the
  // television is actually doing is in `sessions`. Keeping them apart is what lets shouldLoad
  // compare the two instead of guessing.
  const desired = new Map();    // receiverId -> { mediaId, url, title, startSec }
  // How far past the last place heard a TV's own account of where it lost the film is believed. It plays on from what
  // it has fetched while the Mac is silent: about 25 s on the LG. Two minutes leaves room for a TV that holds more.
  const LOST_AHEAD_SEC = 120;
  // The film the Mac last let go of on each TV. A TV that was out of touch then did not hear it: see its greeting.
  const letGoOf = new Map();    // receiverId -> mediaId
  function letGo(receiverId) {
    const want = desired.get(receiverId);
    if (want) letGoOf.set(receiverId, want.mediaId);
    desired.delete(receiverId);
  }

  // lanserver names its own host in a media URL once, when it builds it (lanAddress()), and `desired`
  // keeps that string. After the Mac's address changed mid-film — Ethernet unplugged with Wi-Fi still
  // up, a new DHCP lease after sleep — the TV found the Mac again at its new address and was then sent
  // a LOAD naming the old one: a dead host, and nothing rebuilt the URL. On a Mac with two interfaces
  // the TV could be handed the one it did not use from the first load. The address this session's
  // socket was reached on is proven reachable from this TV, and the media server is the same server,
  // so a URL naming that server's port is re-addressed to it at send time. Other URLs are not ours.
  function reachable(sessionId, url) {
    const at = hub && hub.localAddress ? hub.localAddress(sessionId) : null;
    const ip = at && String(at.address || '').replace(/^::ffff:/, '');
    if (!ip || !net.isIPv4(ip) || !at.port) return url;
    try {
      const u = new URL(url);
      if (!net.isIPv4(u.hostname) || Number(u.port) !== at.port || u.hostname === ip) return url;
      u.hostname = ip;
      return u.toString();
    } catch (e) { return url; }
  }
  function reachableSubs(sessionId, list) {
    return Array.isArray(list) ? list.map((t) => (t && typeof t.url === 'string' ? { ...t, url: reachable(sessionId, t.url) } : t)) : list;
  }
  // A LOAD for this session, with every URL in it naming the address the TV reached.
  // Send the film, and remember which connection has yet to say it got it (`loadingOn`): until the TV names this film,
  // anything it reports is still about the one before. See the idle report in `state`.
  function sendLoad(h, sessionId, want) {
    if (!h.send(sessionId, loadFor(sessionId, want))) return false;
    want.loadingOn = sessionId;
    return true;
  }
  function loadFor(sessionId, want) {
    return proto.load(sessionId, { ...want,
      url: reachable(sessionId, require('./hls-start-position').loadUrl(want.url, want.startSec - (want.timelineOrigin || 0))),
      ...(Array.isArray(want.subtitles) ? { subtitles: reachableSubs(sessionId, want.subtitles) } : {}) });
  }

  function persist() {
    if (!storePath || storeWriteBlocked) return;
    try {
      store.save(storePath, registry);
    } catch (e) {
      // A store that cannot be written is worth saying out loud: pairings made now will not survive
      // a restart. It is not worth stopping playback over. Logged only: nothing listens for an
      // 'error' event on this service, and an EventEmitter throws one that nobody listens to.
      log('could not save the trust store — ' + e.message);
    }
  }

  const emitTargets = () => ev.emit('targets', list());

  function list() {
    // A stopped service has no targets. Reporting paired-but-offline receivers after stop would
    // leave a device list on screen that nothing can act on.
    if (!started) return [];
    const live = [];
    for (const [sessionId, s] of sessions) live.push(Object.assign({ sessionId }, s, { authenticated: trusted(sessionId) }));
    return targets.targetsFrom({ registry, sessions: live });
  }

  // "You stopped here": tell a TV the last film it played (receiver-last.js), or that there is none. Asked of the
  // caller, which owns history; a failure offers nothing rather than something wrong.
  // opts.gone: the film the TV asked for has left the Mac; named only when there is nothing else to offer.
  // undefined: a newer offer is on its way, so this one says nothing. The other titles' pictures follow one by one, but
  // not during a film: nobody sees them, and the Mac may be busy with it. Its end brings a new offer.
  function announceLast(receiverId, opts) {
    if (typeof lastWatched !== 'function') return Promise.resolve(false);
    if (!hub || !sessionFor(receiverId)) return Promise.resolve(false); // nothing is looked up, or fetched ahead, for a TV that is not there
    // The film it asked for has left the Mac (a TV app that knows no ids; the others are refused). Said alone, or the other
    // film would take the card without a word; the offer follows once the TV has shown it, 6 s.
    if (opts && typeof opts.gone === 'string') {
      const { sessionId } = sessionFor(receiverId), t = setTimeout(() => announceLast(receiverId), 6500);
      if (t.unref) t.unref();
      return Promise.resolve(hub.send(sessionId, proto.lastwatched(sessionId, { gone: opts.gone })));
    }
    return Promise.resolve().then(() => lastWatched(receiverId)).catch(() => null).then((offer) => {
      const found = hub && sessionFor(receiverId);
      if (!found || offer === undefined) return false;
      const sent = hub.send(found.sessionId, proto.lastwatched(found.sessionId, offer || {}));
      // Any offer with a film in it, not only one with other titles: the first film's picture follows the list when
      // it was not made in time (receiver-continue.js), and lastPictures knows which are still owed.
      // The big pictures (tv-stills.js) of films that have left this TV's list go now, whatever follows.
      if (sent && stills) stills.keep(receiverId + '|', offer ? [offer, ...(offer.more || [])].filter((t) => t && t.id).map((t) => receiverId + '|' + t.id) : []);
      if (sent && offer && !holdsFilm(found.s)) {
        const small = typeof lastPictures === 'function'
          ? Promise.resolve(lastPictures(receiverId, (id, frame) => hub !== null && !holdsFilm(found.s) && hub.send(found.sessionId, proto.lastframe(found.sessionId, { id, frame })))).catch(() => {})
          : Promise.resolve();
        // Then the big ones, to a TV app that knows them: kept under a token, and the token told. A picture is kept only
        // for a TV that is then told of it. What is not a picture is passed over; false means this TV can take no more.
        if (typeof lastStills === 'function' && stills && require('./receiver-version').knowsStills(found.s.version)) {
          const tell = (id, bytes) => {
            if (hub === null || holdsFilm(found.s) || !sessionFor(receiverId) || sessionFor(receiverId).sessionId !== found.sessionId) return false;
            const token = stills.put(receiverId + '|' + id, bytes);
            if (!token) return true;
            if (hub.send(found.sessionId, proto.laststill(found.sessionId, { id, still: token }))) return true;
            stills.drop(receiverId + '|' + id);
            return false;
          };
          small.then(() => (holdsFilm(found.s) ? null : lastStills(receiverId, tell))).catch(() => {});
        }
      }
      return sent;
    });
  }

  const holdsFilm = (s) => !!s.mediaId || desired.has(s.receiverId);

  function sessionFor(receiverId) {
    for (const [sessionId, s] of sessions) {
      if (s.receiverId === receiverId && trusted(sessionId)) return { sessionId, s };
    }
    return null;
  }

  function start() {
    if (started) return;         // one hub, however many times the application asks
    started = true;

    const loaded = store.load(storePath);
    registry = loaded.registry;
    storeWriteBlocked = !!loaded.writeBlocked;
    if (storeWriteBlocked) log('trust store preserved in place; saving disabled — ' + loaded.error);
    if (loaded.corrupt) log('the trust store was unreadable and has been kept at ' + loaded.corrupt);
    const paired = R.listReceivers(registry).filter((r) => r.paired).length;
    log('started with ' + paired + ' paired receiver(s)');

    hub = createReceiverHub({ registry, macName, appVersion, onLog: (m) => log(m.replace(/^receiver: /, '')), onRegistryChange: persist, ...(aliveMs ? { aliveMs } : {}) });
    wire(hub);

    // Attach to whatever HTTP server lanserver has, now or later, and re-attach if it makes a new
    // one. See lanserver.onServer for why this is a subscription rather than a getter.
    if (lan && typeof lan.onServer === 'function') {
      const owner = hub;
      detach = lan.onServer((server) => {
        if (!started || hub !== owner || attachedTo === server) return;
        detachUpgrade();
        attachedTo = server;
        // This service owns replacement-server attachment and removes its wrapper on stop.
        // Preserve bytes already read by HTTP during upgrade: they may begin the first frame.
        upgradeHandler = (req, socket, head) => { try { hub.handleUpgrade(req, socket, head); } catch (e) { try { socket.destroy(); } catch (e2) {} } };
        server.on('upgrade', upgradeHandler);
        log('control channel attached to the LAN server');
      });
      // And BRING IT UP. lanserver listens lazily — only when something is cast — so at rest there
      // was no open port at all and a television sweeping the network found nothing. Found by
      // running the real application: the receiver is the one consumer that must be able to reach
      // Spritz BEFORE any media exists, because it connects out to us rather than being dialled.
      //
      // The consequence is deliberate and worth stating: Spritz now holds a LAN port open for as
      // long as it is running. That port serves tokenised media, the /spritz/hello identification,
      // and the authenticated control channel — nothing else, and nothing without either a token or
      // a paired credential.
      if (typeof lan.ensureServer === 'function') lan.ensureServer(() => {});
    }
    startBeacon();
    emitTargets();
  }

  // One question, one answer, nothing else. Every other path is refused: this is a beacon, not a
  // server, and it is reachable by anything on the network before any trust exists.
  // `again`: a later try. The first failure is logged, and then only the success.
  function startBeacon(again) {
    if (beacon) return;
    const want = Number.isFinite(beaconPort) ? beaconPort : BEACON_PORT;
    const s = http.createServer((req, res) => {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS' });
        return res.end();
      }
      if ((req.url || '').split('?')[0] !== '/spritz/hello') { res.writeHead(404); return res.end(); }
      // Refuse anything this does not serve, rather than quietly treating a POST as a GET. The
      // beacon is reachable by anything on the network before any trust exists, so the smaller and
      // more explicit its contract, the less there is to reason about later.
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD, OPTIONS', 'Access-Control-Allow-Origin': '*' });
        return res.end();
      }
      const body = JSON.stringify({
        spritz: true,
        name: os.hostname().replace(/\.local$/, ''),
        protocol: proto.PROTOCOL_VERSION, // the protocol's own number, not one written a second time
        // At the connection limit (2026-12-15): the TV cannot see the handshake's 503, so it reads this and says the
        // Mac is full instead of "Reconnecting…". Only while true, so the reply stays as small as it was.
        ...(hub && hub.isFull() ? { full: true } : {}),
        // Where the control channel actually is. Null until lanserver has listened, which a
        // receiver should treat as "not ready yet" rather than as an address.
        port: (lan && typeof lan.serverPort === 'function') ? lan.serverPort() : null
      });
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body),
        'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
      res.end(req.method === 'HEAD' ? undefined : body);
    });
    // A beacon that cannot bind must not stop Spritz: another instance may already hold the port,
    // and everything except discovery still works. It keeps trying, or no TV could find this Mac
    // until Spritz was started again.
    s.on('error', (e) => {
      s.close();                     // a beacon that is already answering can fail too, and would keep the port
      if (beacon !== s) return;      // stopped meanwhile
      beacon = null;
      if (!again) log('discovery beacon could not listen — ' + e.message + '; it keeps trying');
      beaconRetry = setTimeout(() => startBeacon(true), beaconRetryMs);
      beaconRetry.unref();           // waiting must not keep Spritz from quitting
    });
    // Recorded BEFORE listen completes, so that a stop() arriving in the same tick as start() —
    // the application quitting at once, or a caller that never yields — has something to close.
    // Recording it only in the listen callback left that stop() with nothing to do, after which the
    // callback installed a live listener on a service that had already stopped. Nothing ever closed
    // it: the process could not exit and the well-known port stayed taken.
    beacon = s;
    s.listen(want, '0.0.0.0', () => {
      if (beacon !== s) { try { s.close(); } catch (e) {} return; }   // stopped while binding
      log('discovery beacon on port ' + s.address().port);
    });
  }

  function ownsReport(s, msg) {
    const expected = desired.get(s.receiverId) || s;
    if (msg.mediaId != null && expected.mediaId && msg.mediaId !== expected.mediaId) return false;
    if (msg.epoch != null && expected.epoch != null && msg.epoch !== expected.epoch) return false;
    return true;
  }

  function wire(h) {
    h.on('pairing', (e) => {
      log(R.short(e.receiverId) + ' is showing a pairing code');
      ev.emit('pairing', targets.pendingFrom({ pending: h.pending() }));
    });
    h.on('paired', (e) => {
      // Pairing AUTHENTICATES the socket that asked — the hub sets it to AUTHENTICATED inside
      // confirmPairing — but it reports that as `paired`, not `authenticated`. The session must
      // learn which television it is now, or it stayed unattributed and the television showed as
      // "offline" in the device list seconds after a successful pairing. Seen in the real UI.
      const s = sessions.get(e.sessionId);
      if (s) Object.assign(s, { receiverId: e.receiverId, since: clock(), version: e.receiver && e.receiver.version });
      log(R.short(e.receiverId) + ' paired');
      emitTargets();
      ev.emit('pairing', targets.pendingFrom({ pending: h.pending() }));
      announceLast(e.receiverId); // as for a TV that signed in: its last film, or that there is none any more
    });
    h.on('revoked', () => { emitTargets(); });

    h.on('connected', ({ sessionId }) => {
      sessions.set(sessionId, { receiverId: null, state: 'idle', since: clock(), unheard: true }); // until its greeting is read
    });

    h.on('authenticated', ({ sessionId, receiverId, receiver }) => {
      const s = sessions.get(sessionId) || {};
      sessions.set(sessionId, Object.assign(s, {
        receiverId, since: clock(),
        version: (receiver && receiver.version) || null
      }));
      log(R.short(receiverId) + ' authenticated');
      emitTargets();
      announceLast(receiverId);
    });

    h.on('auth.failed', ({ sessionId, receiverId, reason }) => {
      const s = sessions.get(sessionId);
      if (s) s.receiverId = receiverId || s.receiverId;
      log(R.short(receiverId) + ' authentication failed — ' + reason);
      emitTargets();
    });

    // THE critical seam. A receiver's greeting only reaches here once the hub has authenticated it.
    h.on('capabilities', ({ sessionId, msg }) => {
      const s = sessions.get(sessionId);
      if (!s || !trusted(sessionId)) return;
      s.profile = require('./device-profile').fromReceiver(msg.reported, s.receiverId);
      log(R.short(s.receiverId) + ' reported decoder profile: ' + s.profile.maxHeight + 'p, HEVC4K=' + s.profile.hevc4k);
    });

    h.on('hello', ({ sessionId, msg }) => {
      const s = sessions.get(sessionId);
      if (!s || !trusted(sessionId)) return;
      cancelLost(s.receiverId); // it came back
      s.unheard = false;
      // Record what the receiver says it is holding BEFORE deciding anything. This is knowledge
      // about the television, worth having even when the application has no plans for it — without
      // it, re-picking the film already on screen looked like "holding nothing" and restarted it.
      if (msg.playing && msg.playing.mediaId && (!desired.has(s.receiverId) || ownsReport(s, msg.playing))) {
        Object.assign(s, {
          mediaId: msg.playing.mediaId,
          epoch: msg.playing.epoch == null ? null : String(msg.playing.epoch),
          currentTime: Number.isFinite(msg.playing.currentTime) ? msg.playing.currentTime : null,
          state: msg.playing.state || s.state,
          at: clock()
        });
        emitTargets();
      }
      const want = desired.get(s.receiverId) || null;
      // Stopped on the TV while it was out of touch: no idle report came, so this greeting is the first the Mac hears
      // of it. Only a Stop later than the cast counts, or casting the same film again would be undone by an old one.
      const stop = msg.stopped;
      if (want && stop && !(msg.playing && msg.playing.mediaId) && stop.mediaId === want.mediaId && clock() - stop.agoMs >= want.askedAt) {
        log(R.short(s.receiverId) + ' was stopped on the TV while it was out of touch');
        clearPlayback(s); s.state = 'idle'; s.at = clock(); desired.delete(s.receiverId);
        ev.emit('playback-stopped', { receiverId: s.receiverId });
        emitTargets();
        return;
      }
      // The TV waited for this film on its "isn't answering" card, and says where its picture stopped. That is later
      // than the last place heard here, by what it played while this Mac was silent (11 s on the LG, 2026-12-30). It is
      // believed only where the TV could have got to: a place before the last one heard is a clock that was reset,
      // and one far past it is not this viewing.
      const lost = !(msg.playing && msg.playing.mediaId) ? msg.lost || null : null;
      if (want && lost && lost.mediaId === want.mediaId && lost.at >= want.startSec && lost.at <= want.startSec + LOST_AHEAD_SEC) {
        if (lost.at !== want.startSec) log(R.short(s.receiverId) + ' lost the film at ' + lost.at.toFixed(1) + 's, ' + (lost.at - want.startSec).toFixed(1) + 's past the last place heard');
        want.startSec = lost.at;
      }
      // Nothing is wanted there any more (Stop or Return to Mac while it was away, or two minutes passed): it would
      // wait on that card for a film that is not coming. Stop sends it home, where the film is offered again.
      if (!want && lost) {
        log(R.short(s.receiverId) + ' is waiting for a film that is no longer wanted there; telling it to stop');
        h.send(sessionId, proto.stop(sessionId));
      }
      // The list of episodes goes with the film, not with the connection it was sent on.
      if (want && want.episodes) s.episodes = want.episodes;
      // shouldLoad decides. This function's contribution is facts: what the receiver says it is
      // holding (inside msg.playing) and what the application wants (mediaId). No policy here.
      const d = shouldLoad({ hello: msg, desired: want });
      if (d.load) {
        if (!want) {
          // Nothing the application wants yet — a receiver announcing itself after an app restart,
          // before anyone has chosen a film. Logged anyway: a support log that goes silent here
          // cannot answer "why did nothing happen when the TV reconnected?".
          log(R.short(s.receiverId) + ' connected with nothing requested' +
            (msg.playing && msg.playing.mediaId ? ' (it is holding ' + msg.playing.mediaId + ')' : ' (holding nothing)'));
          return;
        }
        log(R.short(s.receiverId) + ' load requested: ' + d.why + ', start=' + want.startSec.toFixed(1) + 's, autoplay=' + want.autoplay);
        if (!sendLoad(h, sessionId, want)) {
          log(R.short(s.receiverId) + ' reconnect load could not be sent; intent retained');
        } else if (!s.mediaId) {
          // The film is on its way to a TV that came back without it. Saying so keeps the Mac in control while it
          // loads; a TV already reporting a film keeps its own reading until it reports the new one.
          Object.assign(s, { mediaId: want.mediaId, epoch: want.epoch, state: 'loading', currentTime: null, at: clock() });
        }
        if (want.episodes) h.send(sessionId, proto.episodes(sessionId, want.episodes.list)); // its page may have restarted
        if (want.next) h.send(sessionId, proto.nextbutton(sessionId, want.next));
        emitTargets();
        return;
      }
      if (d.adopt) {
        // Adopt the television's own reading rather than reconstructing one. This is the line that
        // stops a reconnect restarting a film — measured before it existed: healthy playback at
        // 5905.4s restarted at 7.8s.
        Object.assign(s, { state: d.adopt.state, mediaId: d.adopt.mediaId, epoch: d.adopt.epoch, currentTime: d.adopt.currentTime, at: clock() });
        log(R.short(s.receiverId) + ' adopted existing playback at ' +
          (d.adopt.currentTime == null ? 'an unknown position' : d.adopt.currentTime.toFixed(1) + 's') + ' (' + d.adopt.state + ')');
        emitTargets();
        // Subtitles learned after the load (addSubtitles) may never have reached this television — it
        // could have been reconnecting when they were sent. They are not in the film it is holding,
        // and adopting means no load will carry them, so send them again. A receiver that already has
        // them ignores a second list.
        if (want && want.lateSubtitles && want.mediaId === d.adopt.mediaId && (want.epoch || null) === (d.adopt.epoch || null)) {
          h.send(sessionId, proto.subtitles(sessionId, { mediaId: want.mediaId, epoch: want.epoch, subtitles: reachableSubs(sessionId, want.subtitles) }));
        }
        // The same goes for when its Next episode button comes up: that may have been said while it was away.
        if (want && want.next && want.mediaId === d.adopt.mediaId) h.send(sessionId, proto.nextbutton(sessionId, want.next));
        // And for the Up Next card: "Still watching?" is said once, not every second.
        if (want.upnext) h.send(sessionId, proto.upnext(sessionId, want.upnext));
        return;
      }
      // The Mac let go of it while it was away (Cancel, or the next film stayed on the Mac). On that film, finished, it
      // would wait for nothing: it goes home.
      if (msg.playing && msg.playing.state === 'ended' && msg.playing.mediaId === letGoOf.get(s.receiverId)) h.send(sessionId, proto.stop(sessionId));
      emitTargets(); // greeted, holding nothing, nothing wanted: idle, and now known to be
    });

    h.on('tracks', ({ sessionId, msg }) => {
      const s = sessions.get(sessionId);
      if (!s || !ownsReport(s, msg)) return;
      const want = desired.get(s.receiverId);
      s.trackMediaId = msg.mediaId; s.trackEpoch = msg.epoch == null ? null : String(msg.epoch);
      s.tracks = want && want.audioCatalog ? { ...msg.tracks, audio: want.audioCatalog } : msg.tracks;
      log(R.short(s.receiverId) + ' tracks: audio=' + msg.tracks.audio.length + ', subtitles=' + msg.tracks.subtitles.length);
      const selected = msg.tracks.subtitles.find(t => t.selected);
      if (want && msg.mediaId === want.mediaId && (msg.epoch == null ? null : String(msg.epoch)) === want.epoch) {
        const observed = selected ? selected.id : 'off';
        // An older inventory must not overwrite a just-sent selection before its
        // acknowledgement; TV-local choices are authoritative after that point.
        if (!want.subtitleSelectionPending || observed === want.subtitleTrackId) {
          want.subtitleTrackId = observed; want.subtitleSelectionPending = false;
          // A confirmed change is the viewer's choice for the show, whether made on the TV or sent from the Mac
          // (2026-12-17). What the film opened with is not a choice, nor is the same inventory reported again.
          if (observed !== want.confirmedSubtitle) {
            want.confirmedSubtitle = observed;
            ev.emit('subtitle-choice', { receiverId: s.receiverId, mediaId: want.mediaId, trackId: observed, lang: subLanguage.langOf(want.subtitles, observed) });
          }
        }
      }
      if (selected) log(R.short(s.receiverId) + ' subtitle ' + selected.id + ': readyState=' + (selected.readyState == null ? 'unknown' : selected.readyState) + ', cues=' + (selected.cueCount == null ? 'unknown' : selected.cueCount));
      emitTargets();
    });

    h.on('select-track', ({ sessionId, msg }) => {
      const s = sessions.get(sessionId);
      if (!s || !trusted(sessionId) || !ownsReport(s, msg)) return;
      const failed = (why) => {
        log(R.short(s.receiverId) + ' track request failed: ' + (why || 'unknown'));
        ev.emit('track-request-error', { receiverId: s.receiverId, why: why || 'Track selection failed' });
        if (!/superseded/.test(why || '')) command(s.receiverId, 'answer', { request: 'track', state: 'failed', reason: 'track' }); // a newer choice is not a failure
      };
      Promise.resolve(command(s.receiverId, 'select-track', msg)).then(result => { if (!result || !result.ok) failed(result && result.why); }, () => failed());
    });

    h.on('loaded', ({ sessionId, msg }) => {
      const s = sessions.get(sessionId);
      if (!s || !ownsReport(s, msg)) return;
      log(R.short(s.receiverId) + ' loaded media, duration ' +
        (Number.isFinite(msg.durationSec) ? Math.round(msg.durationSec) + 's' : 'unknown'));
      const mediaId = has(msg, 'mediaId') ? msg.mediaId : s.mediaId;
      const epoch = has(msg, 'epoch') ? (msg.epoch == null ? null : String(msg.epoch)) : (mediaId === s.mediaId ? s.epoch : null);
      const changed = s.mediaId !== mediaId || s.epoch !== epoch;
      if (changed) {
        s.currentTime = null;
        if (s.trackMediaId !== mediaId || s.trackEpoch !== epoch) s.tracks = null;
      }
      s.mediaId = mediaId; s.epoch = epoch;
      s.awaitingPlaybackClock = true;
      if (has(msg, 'durationSec')) s.durationSec = msg.durationSec;
      else if (changed) s.durationSec = null;
      s.at = clock();
      emitTargets();
    });

    const reqOf = (msg) => (has(msg, 'req') ? { req: msg.req } : {}); // the TV's number for a request, for the answer

    // The viewer answered the Up Next card with the TV remote.
    h.on('upnext', ({ sessionId, msg }) => {
      const s = sessions.get(sessionId);
      if (!s || (msg.choice !== 'play' && msg.choice !== 'cancel')) return;
      const film = typeof msg.mediaId === 'string' ? { mediaId: msg.mediaId } : {}; // named: its Next episode button, not the card
      log(R.short(s.receiverId) + ' up next: ' + msg.choice + (film.mediaId ? ' (next button)' : ''));
      ev.emit('upnext-choice', { receiverId: s.receiverId, choice: msg.choice, ...film, ...reqOf(msg) });
    });

    // CH+ / CH−: the viewer asked for the next or previous episode (go: false names it, go: true plays it). Only the
    // receiverId, the direction and that flag leave here; the window steps its own list.
    h.on('episode', ({ sessionId, msg }) => {
      const s = sessions.get(sessionId);
      if (!s || !s.receiverId || (msg.dir !== 'next' && msg.dir !== 'prev')) return;
      log(R.short(s.receiverId) + ' episode: ' + msg.dir + (msg.go ? ' (play)' : ''));
      ev.emit('episode', { receiverId: s.receiverId, dir: msg.dir, go: msg.go === true, ...reqOf(msg) });
    });

    // Episode picker: the viewer picked a row of the list sent with this film. Only the receiverId, the film and the
    // row leave here; the window maps the row back to its own list.
    h.on('episodes', ({ sessionId, msg }) => {
      const s = sessions.get(sessionId);
      if (!s || !s.receiverId || !Number.isInteger(msg.play)) return;
      const sent = s.episodes;
      if (!sent || (msg.mediaId && msg.mediaId !== sent.mediaId)) return;
      log(R.short(s.receiverId) + ' episodes: picked row ' + msg.play);
      ev.emit('episodes-play', { receiverId: s.receiverId, play: sent.first + msg.play, ...reqOf(msg) });
    });

    // "You stopped here" and "Continue watching": the viewer chose Resume, Start over, an episode or Remove from list.
    // Only the receiverId, that word and the id the Mac gave the title leave here; main looks up what it offered this TV.
    h.on('carryon', ({ sessionId, msg }) => {
      const s = sessions.get(sessionId);
      const row = msg.from === 'episode' && Number.isInteger(msg.play) ? msg.play : null;
      if (!s || !s.receiverId || (!['resume', 'start', 'remove', 'again'].includes(msg.from) && row === null)) return;
      log(R.short(s.receiverId) + ' carry on: ' + msg.from + (row !== null ? ' row ' + row : ''));
      ev.emit('carryon', { receiverId: s.receiverId, from: msg.from, ...(row !== null ? { play: row } : {}), ...(msg.id === undefined ? {} : { id: msg.id }), ...reqOf(msg) });
    });

    // Cancel: the viewer gave up waiting for that request.
    h.on('cancel', ({ sessionId, msg }) => {
      const s = sessions.get(sessionId);
      if (!s || !s.receiverId) return;
      log(R.short(s.receiverId) + ' cancelled its request');
      ev.emit('cancel', { receiverId: s.receiverId, req: msg.req });
    });

    // Subtitle timing the viewer kept on the TV. main saves it only for the film it sent this TV.
    h.on('subdelay', ({ sessionId, msg }) => {
      const s = sessions.get(sessionId);
      if (!s || !s.receiverId) return;
      ev.emit('subdelay', { receiverId: s.receiverId, mediaId: msg.mediaId, sec: msg.sec });
    });

    // The TV remote was used. Only the receiverId leaves here: the renderer decides whether that TV is the one
    // playing for this Mac.
    h.on('activity', ({ sessionId }) => {
      const s = sessions.get(sessionId);
      if (s) ev.emit('activity', { receiverId: s.receiverId });
    });

    // The TV left Spritz, or came back (Home, another input or app, sleep). Only that flag reaches main.
    h.on('away', ({ sessionId, msg }) => {
      const s = sessions.get(sessionId);
      if (!s || !s.receiverId || typeof msg.hidden !== 'boolean') return;
      log(R.short(s.receiverId) + (msg.hidden ? ' left Spritz (hidden)' : ' back in Spritz'));
      ev.emit('away', { receiverId: s.receiverId, hidden: msg.hidden });
    });

    h.on('state', ({ sessionId, msg }) => {
      const s = sessions.get(sessionId);
      if (!s || !ownsReport(s, msg)) return;
      // A state that names no media, arriving while this session holds none, is not about
      // playback. Seen on hardware: after a fatal decode error the dead video element still fires
      // a trailing DOM `pause`, and the television reported "paused" with no media — which logged
      // a transition for a film that no longer exists. Nothing is learned from it; ignore it.
      // One exception: the TV has said it is loading this film (`heldOn`) and now holds nothing. That is Stop, or Back,
      // before the picture; ignoring it left the Mac on "Playing on TV" (LG 2026-12-22).
      const want = desired.get(s.receiverId);
      const stoppedLoading = !!want && want.heldOn === sessionId && msg.state === 'idle' && has(msg, 'mediaId');
      if (!msg.mediaId && !s.mediaId && !stoppedLoading) return;
      // Log TRANSITIONS, not every frame. A support log has to answer "did it actually play, and
      // where did it stop" without being a wall of position reports — and without the `stalled`
      // flag, which fires at every segment boundary on healthy playback and would drown the signal.
      const who = viewing.state(s, msg); // buffering, and who asked for a pause (receiver-viewing-log.js)
      if (s.state !== msg.state) {
        log(R.short(s.receiverId) + ' ' + msg.state +
          (Number.isFinite(s.currentTime) ? ' at ' + s.currentTime.toFixed(1) + 's' : '') + who);
      }
      s.state = msg.state;
      if (want && msg.mediaId === want.mediaId &&
          (msg.epoch == null ? null : String(msg.epoch)) === want.epoch) {
        want.loadingOn = null; want.heldOn = sessionId;
        if (msg.state === 'playing' || msg.state === 'paused') want.autoplay = msg.state === 'playing';
      }
      // This is an observation from the current authenticated receiver, not an inference from the
      // controller having sent Stop. The webOS receiver's Stop acknowledgement explicitly carries
      // mediaId:null and omits all the other playback fields, so that one fact invalidates the whole
      // presentation cache. An omitted mediaId remains different; partial state reports do not
      // assert that anything was unloaded.
      if (msg.state === 'idle' && has(msg, 'mediaId') && msg.mediaId === null) {
        clearPlayback(s);
        // Choosing another film ends the old stream, and the TV's player fails on it: its "idle" can arrive after the
        // new film was sent. That is the old film letting go, not Stop. Taking it as Stop tore down the new stream and
        // the TV showed "Can't play" (measured on the LG 2026-12-22, 6 to 45 ms before it reported loading).
        if (want && want.loadingOn === sessionId) log(R.short(s.receiverId) + ' let go of the film before; the new one is on its way');
        else {
          desired.delete(s.receiverId);
          ev.emit('playback-stopped', { receiverId: s.receiverId, ...(want ? { mediaId: want.mediaId } : {}) });
        }
      }
      s.at = clock();
      emitTargets();
    });

    h.on('position', ({ sessionId, msg }) => {
      const s = sessions.get(sessionId);
      if (!s || !ownsReport(s, msg)) return;
      viewing.position(s, msg);
      if ((has(msg, 'mediaId') && msg.mediaId !== s.mediaId) || (has(msg, 'epoch') && msg.epoch !== s.epoch)) {
        for (const field of ['currentTime', 'durationSec']) if (!has(msg, field)) s[field] = null;
      }
      for (const field of ['mediaId', 'epoch', 'currentTime', 'durationSec']) {
        if (has(msg, field)) s[field] = msg[field];
      }
      s.at = clock();
      // `epoch` and `currentTime` travel together: the time is EPOCH-LOCAL as the television counts
      // it, and only the epoch says how to turn it into film time (transport-epoch.js toLogical).
      // A page restart loses the TV's player. Retain its last confirmed position for the
      // replacement LOAD, in the same transport clock as the retained URL.
      if (Number.isInteger(msg.videoWidth) && Number.isInteger(msg.videoHeight) && msg.videoWidth > 0 && msg.videoHeight > 0) {
        const resolution = msg.videoWidth + 'x' + msg.videoHeight;
        if (s.decodedResolution !== resolution) {
          s.decodedResolution = resolution;
          log(R.short(s.receiverId) + ' decoded video: ' + resolution);
        }
      }
      const want = desired.get(s.receiverId);
      if (s.awaitingPlaybackClock && msg.seeking !== true && msg.mediaId === s.mediaId &&
          Number.isFinite(msg.currentTime) && typeof msg.paused === 'boolean') {
        s.awaitingPlaybackClock = false;
        log(R.short(s.receiverId) + ' first playback clock at ' + msg.currentTime.toFixed(1) +
          's, paused=' + msg.paused + ', epoch=' + (s.epoch == null ? 'none' : s.epoch));
      }
      if (want && msg.mediaId === want.mediaId &&
          (msg.epoch == null ? null : String(msg.epoch)) === want.epoch &&
          Number.isFinite(msg.currentTime) && msg.currentTime >= 0 && msg.seeking !== true &&
          (s.state === 'playing' || s.state === 'paused')) {
        want.startSec = msg.currentTime;
      }
      ev.emit('position', { receiverId: s.receiverId, mediaId: s.mediaId || null, epoch: s.epoch == null ? null : String(s.epoch),
        currentTime: msg.currentTime, durationSec: msg.durationSec, paused: msg.paused, seeking: msg.seeking, requestedTime: msg.requestedTime });
    });

    h.on('error', ({ sessionId, msg }) => {
      const s = sessions.get(sessionId) || {};
      if (!ownsReport(s, msg)) return;
      const reportedOwner = { mediaId: msg.mediaId == null ? s.mediaId : msg.mediaId,
        epoch: msg.epoch == null ? s.epoch : msg.epoch, identitySupplied: msg.mediaId != null || msg.epoch != null,
        mediaIdentitySupplied: msg.mediaId != null, epochIdentitySupplied: msg.epoch != null };
      log(R.short(s.receiverId) + ' reported a playback error ' + (msg.code || '?') + (msg.fatal ? ' (fatal)' : '') + ' — ' + (msg.message || ''));
      // A FATAL error means the receiver is no longer holding a playable film, whatever it last
      // said. Keeping the old claim makes choosing that film again do nothing at all: shouldLoad is
      // told the receiver already has it, and the viewer clicks into silence. Measured after
      // quitting Spritz mid-playback — "already holds this film — not reloading", twice, with a
      // blank television.
      //
      // NON-fatal errors are left alone deliberately: autoplay refusal arrives this way, and a film
      // sitting paused is still a film the receiver is holding.
      if (msg.fatal && s.receiverId) {
        clearPlayback(s); s.state = 'idle'; s.at = clock();
        const want = desired.get(s.receiverId);
        if (want) want.heldOn = null; // the idle that follows is the failure, not Stop
        emitTargets();
      }
      ev.emit('playback-error', Object.assign({ receiverId: s.receiverId, code: msg.code, message: msg.message, fatal: msg.fatal, ...(Number.isFinite(msg.requestedTime) && msg.requestedTime >= 0 ? { requestedTime: msg.requestedTime } : {}) }, reportedOwner));
    });

    h.on('disconnected', ({ sessionId, why }) => {
      const s = sessions.get(sessionId);
      sessions.delete(sessionId);
      if (s && s.receiverId) log(R.short(s.receiverId) + ' disconnected — ' + why);
      // A clean close is the receiver app going away (quit on the TV): the film went with it. The app closes its
      // socket itself only on its find/pair screens or after a socket error, never while playing, so this is
      // not the outage the hub keeps playback alive through. Forget the film, as Stop on the remote does, so the
      // app opened again later is not sent it, and tell the Mac. A dropped socket still waits for a reconnect.
      if (s && s.receiverId && why === 'closed by receiver' && desired.has(s.receiverId)) {
        const { mediaId } = desired.get(s.receiverId);
        clearPlayback(s); desired.delete(s.receiverId);
        ev.emit('playback-stopped', { receiverId: s.receiverId, mediaId, closed: true });
      } else if (s && s.receiverId && desired.has(s.receiverId) && !sessionFor(s.receiverId)) {
        const id = s.receiverId;
        cancelLost(id);
        const t = setTimeout(() => {
          lostTimers.delete(id);
          if (sessionFor(id) || !desired.has(id)) return; // it came back, or the film was stopped meanwhile
          log(R.short(id) + ' did not come back within ' + Math.round(lostAfterMs / 1000) + ' s — lost contact; the Mac takes the film back');
          const { mediaId } = desired.get(id);
          desired.delete(id);
          ev.emit('playback-stopped', { receiverId: id, mediaId, closed: true, lost: true });
        }, lostAfterMs);
        if (t && t.unref) t.unref();
        lostTimers.set(id, t);
      }
      emitTargets();
      // The hub cancels a dead socket's pairing code. Without telling the Mac, a TV that left
      // mid-pairing kept its "is showing a pairing code" prompt and the Cast button up, and the code
      // it had shown then failed with "no pending pairing matches that code".
      ev.emit('pairing', targets.pendingFrom({ pending: h.pending() }));
    });
  }

  // ---- what the application asks for ----------------------------------------------------------

  // Send a prepared playback plan to a receiver.
  //
  // `plan` is produced by Spritz's existing media analysis — this module does not inspect it beyond
  // the fields the protocol carries. `startSec` is a FACT (a resume point, or where local playback
  // had reached), not a policy: whether to load at all is shouldLoad's decision, taken against what
  // the receiver reports it is already holding.
  function play(receiverId, plan) {
    if (plan && plan.startSec != null && (!Number.isFinite(plan.startSec) || plan.startSec < 0)) return { ok: false, loaded: false, why: 'invalid start position' };
    if (!hub) return { ok: false, why: 'receiver service not started' };
    const found = sessionFor(receiverId);
    if (!found) return { ok: false, why: 'receiver is not connected' };
    const want = {
      mediaId: String(plan && plan.mediaId || ''),
      // Which transport of the film the URL is; null when the URL is not epoch-backed.
      epoch: plan && plan.epoch != null ? String(plan.epoch) : null,
      url: String(plan && plan.url || ''),
      ...(Array.isArray(plan && plan.subtitles) ? { subtitles: plan.subtitles.slice() } : {}),
      ...(Array.isArray(plan && plan.audioCatalog) ? { audioCatalog: plan.audioCatalog.slice(0, 32) } : {}),
      ...(plan && typeof plan.subtitleTrackId === 'string' ? { subtitleTrackId: plan.subtitleTrackId, subtitleSelectionPending: true } : {}),
      // What the film opens with, so the TV confirming it is not reported as the viewer's choice.
      confirmedSubtitle: plan && typeof plan.subtitleTrackId === 'string' ? plan.subtitleTrackId : 'off',
      ...(plan && plan.timelineOrigin !== undefined ? { timelineOrigin: plan.timelineOrigin, sourceDuration: plan.sourceDuration } : {}),
      ...(plan && typeof plan.picture === 'string' ? { picture: plan.picture } : {}),
      // The remembered subtitle delay (#221). It was dropped here, so it never reached the TV (review 2026-12-15).
      ...(Number.isFinite(plan && plan.subDelay) && plan.subDelay !== 0 ? { subDelay: plan.subDelay } : {}),
      req: plan && plan.req, // the TV's number, when it asked for this film; kept, as a reconnect may be what sends it
      title: (plan && plan.title) || null,
      startSec: Number.isFinite(plan && plan.startSec) ? plan.startSec : 0,
      autoplay: !(plan && plan.autoplay === false)
    };
    if (!want.mediaId || !want.url) return { ok: false, why: 'a plan needs a mediaId and a url' };
    if (!proto.parse(proto.serialize(proto.load(found.sessionId, want))).ok) return { ok: false, why: 'invalid receiver playback plan' };
    want.askedAt = clock(); // see `stopped` in the greeting
    const before = desired.get(receiverId);
    if (before && before.mediaId === want.mediaId) for (const k of ['episodes', 'next']) if (before[k]) want[k] = before[k]; // same film from another point
    desired.set(receiverId, want);

    // Ask the same authority the reconnect path asks, from the receiver's CURRENT state — so
    // choosing the film that is already playing does not restart it.
    const s = found.s;
    const hello = { role: 'receiver', playing: s.mediaId ? { mediaId: s.mediaId, epoch: s.epoch == null ? null : s.epoch, currentTime: s.currentTime, state: s.state } : null };
    const d = plan && plan.forceReload === true ? { load: true, why: 'explicit failed-replacement recovery' } : shouldLoad({ hello, desired: want, asked: true });
    if (!d.load) {
      log(R.short(receiverId) + ' already holds this film — not reloading (' + d.why + ')');
      return { ok: true, loaded: false, why: d.why };
    }
    log(R.short(receiverId) + ' load requested: ' + d.why + ', start=' + want.startSec.toFixed(1) + 's, autoplay=' + want.autoplay);
    if (!sendLoad(hub, found.sessionId, want)) {
      log(R.short(receiverId) + ' load could not be sent; awaiting reconnection');
      return { ok: false, loaded: false, why: 'receiver load could not be sent' };
    }
    return { ok: true, loaded: true, why: d.why };
  }

  // Subtitles for the film a receiver was already sent, learned afterwards (a torrent MP4's track
  // list sits in an index at the end of the file; see receiver-late-subtitles.js). Only for the film
  // still wanted: a list that arrives after the viewer moved on is dropped here, not on the TV. The
  // intent records them, so a reconnect — whether it reloads or adopts — still carries them.
  function addSubtitles(receiverId, { mediaId, epoch, subtitles: list } = {}) {
    if (!hub) return { ok: false, why: 'receiver service not started' };
    const want = desired.get(receiverId);
    const ep = epoch == null ? null : String(epoch);
    if (!want || want.mediaId !== String(mediaId || '') || want.epoch !== ep) return { ok: false, why: 'subtitles superseded' };
    if (Array.isArray(want.subtitles) && want.subtitles.length) return { ok: false, why: 'the film already has subtitles' };
    const found = sessionFor(receiverId);
    const msg = proto.subtitles(found ? found.sessionId : null, { mediaId: want.mediaId, epoch: ep, subtitles: list });
    if (!proto.parse(proto.serialize(msg)).ok) return { ok: false, why: 'invalid subtitles' };
    want.subtitles = msg.subtitles.slice(); want.lateSubtitles = true;
    log(R.short(receiverId) + ' late subtitles: ' + want.subtitles.length + ' track(s)');
    if (!found) return { ok: false, why: 'receiver is not connected; sent on reconnect' };
    return { ok: hub.send(found.sessionId, { ...msg, subtitles: reachableSubs(found.sessionId, msg.subtitles) }) };
  }

  // When the film on a TV offers the next one, or that nothing follows. News only: it records no wish and touches no
  // media. Kept with the film, so a TV that was away when it was said hears it on its return.
  function tellNext(receiverId, arg) {
    const a = arg || {}, next = a.none ? { mediaId: a.mediaId, none: true } : { mediaId: a.mediaId, sec: a.sec, title: displayTitle(a.title), queue: a.queue === true };
    if (!proto.parse(proto.serialize(proto.nextbutton('', next))).ok) return { ok: false, why: 'invalid next button' };
    log(R.short(receiverId) + ' next button: ' + (next.none ? 'nothing follows' : 'from ' + Math.round(next.sec) + ' s'));
    const want = desired.get(receiverId), found = sessionFor(receiverId);
    if (want && want.mediaId === next.mediaId) want.next = next;
    return found ? { ok: hub.send(found.sessionId, proto.nextbutton(found.sessionId, next)) } : { ok: false, why: 'receiver is not connected' };
  }

  // The Up Next card. It records no wish and touches no media either, and is kept with the film for the same reason.
  function tellUpNext(receiverId, card) {
    const want = desired.get(receiverId), found = sessionFor(receiverId);
    if (want) want.upnext = card.close ? null : card;
    return found ? { ok: hub.send(found.sessionId, proto.upnext(found.sessionId, card)) } : { ok: false, why: 'receiver is not connected' };
  }

  function command(receiverId, what, arg) {
    if (what === 'seek' && (!Number.isFinite(arg) || arg < 0)) return { ok: false, why: 'invalid seek position' };
    if (!hub) return { ok: false, why: 'receiver service not started' };
    if (what === 'nextbutton') return tellNext(receiverId, arg);
    if (what === 'upnext') return tellUpNext(receiverId, arg);
    const found = sessionFor(receiverId);
    if (!found) {
      if (what === 'let-go') letGo(receiverId); // the next film stays on the Mac
      // A Stop while the TV is away (switched off, off the Wi-Fi) still stops: the TV is not told, but it must
      // not be sent the film again when it comes back. It used to return before clearing that (review rx-1).
      if (what === 'stop') {
        cancelLost(receiverId);
        letGo(receiverId);
        if (lan && typeof lan.cancelActive === 'function') { try { lan.cancelActive(); } catch (e) {} }
        log(R.short(receiverId) + ' stopped while away; it will not be sent the film again');
        return { ok: false, away: true, why: 'receiver is not connected' }; // away: nothing left to retry, the film is let go
      }
      return { ok: false, why: 'receiver is not connected' };
    }
    const sid = found.sessionId;
    if (what === 'select-track') {
      log(R.short(receiverId) + ' track request: ' + (arg && arg.kind) + ' ' + String(arg && arg.trackId).slice(0, 32));
      if (!arg || arg.mediaId !== found.s.mediaId || (arg.epoch == null ? null : String(arg.epoch)) !== found.s.epoch) return { ok: false, why: 'track selection superseded' };
      const kind = arg.kind, trackId = String(arg.trackId);
      const items = found.s.tracks && found.s.tracks[kind === 'audio' ? 'audio' : 'subtitles'];
      if (!['audio', 'subtitle'].includes(kind) || !items || !(kind === 'subtitle' && trackId === 'off') && !items.some(t => t.id === trackId)) return { ok: false, why: 'track unavailable' };
      if (kind === 'audio' && trackId.startsWith('source-audio-')) {
        return typeof onSelectTrack === 'function' ? onSelectTrack(receiverId, arg) : { ok: false, why: 'Source audio selection unavailable' };
      }
      const ok = hub.send(sid, proto.envelope('select-track', sid, { mediaId: arg.mediaId, epoch: arg.epoch, kind, trackId }));
      const want = desired.get(receiverId);
      if (ok && kind === 'subtitle' && want && want.mediaId === arg.mediaId && want.epoch === (arg.epoch == null ? null : String(arg.epoch))) {
        want.subtitleTrackId = trackId; want.subtitleSelectionPending = true;
      }
      return { ok };
    }
    // Episode picker: the list for the film on this TV, labelled from the file names; nothing when there is one file.
    if (what === 'episodes') {
      const a = arg || {}, l = episodeList.listFor(a.names, a.now);
      if (!l) return { ok: false, why: 'no list' };
      const s = sessions.get(sid);
      const sent = { mediaId: a.mediaId || null, first: l.first, list: { mediaId: a.mediaId, show: l.show, season: l.season, items: l.items, playing: l.now } };
      if (s) s.episodes = sent;
      const want = desired.get(receiverId);
      if (want && want.mediaId === sent.mediaId) want.episodes = sent; // for after a reconnect
      return { ok: hub.send(sid, proto.episodes(sid, sent.list)) };
    }
    // CH+ / CH−: the episode's name for the TV's card, as the TV names films elsewhere ("Show · S02E08").
    if (what === 'episode') {
      const a = arg || {};
      return { ok: hub.send(sid, proto.episode(sid, a.none ? { dir: a.dir, none: true } : { dir: a.dir, title: displayTitle(a.title) })) };
    }
    // What became of the TV's request. Logged, so a refusal can be told from a request that went missing.
    if (what === 'answer') {
      const a = arg || {};
      if (!proto.answerOk(a)) return { ok: false, why: 'invalid answer' };
      log(R.short(receiverId) + ' answered ' + a.request + ': ' + a.state + ' (' + (a.stage || a.reason) + ')');
      return { ok: hub.send(sid, proto.answer(sid, a)) };
    }
    // Torrent progress for the TV's waiting card: news only, it records no desire and touches no media.
    if (what === 'download') return { ok: hub.send(sid, proto.download(sid, arg || {})) };
    const msg = what === 'play' ? proto.play(sid)
      : what === 'pause' ? proto.pause(sid)
        : what === 'stop' ? proto.stop(sid)
          : what === 'seek' ? proto.seek(sid, { toSec: arg })
            : null;
    if (!msg) return { ok: false, why: 'unknown command ' + what };
    const want = desired.get(receiverId);
    if (want && (what === 'play' || what === 'pause')) want.autoplay = what === 'play';
    if (want && what === 'seek') want.startSec = arg;
    viewing.asked(receiverId, what);
    if (what === 'stop') {
      letGo(receiverId);
      // Release the media too. Measured: after a stop the television went idle and the live-HLS
      // ffmpeg kept transcoding for nobody until the next cast happened to cancel it. Pause is not
      // this — the film is still on screen and the session must stay.
      if (lan && typeof lan.cancelActive === 'function') { try { lan.cancelActive(); } catch (e) {} }
    }
    return { ok: hub.send(sid, msg) };
  }

  function confirmPairing(code) {
    if (!hub) return { ok: false, why: 'receiver service not started' };
    const r = hub.confirmPairing(code);
    emitTargets();
    ev.emit('pairing', targets.pendingFrom({ pending: hub.pending() }));
    return r;
  }

  function revoke(receiverId) {
    if (!hub) return { ok: false, why: 'receiver service not started' };
    const r = hub.revoke(receiverId);
    if (stills) stills.dropAll(receiverId + '|'); // a TV that is removed keeps no pictures of what was watched on it
    desired.delete(receiverId);
    emitTargets();
    return r;
  }

  function stop() {
    if (!started) return;
    started = false;
    try { if (detach) detach(); } catch (e) {}
    detach = null;
    detachUpgrade();
    try { if (beacon) beacon.close(); } catch (e) {}
    beacon = null;
    clearTimeout(beaconRetry);
    try { if (hub) hub.teardown(); } catch (e) {}
    hub = null;
    sessions.clear();
    desired.clear();
    for (const t of lostTimers.values()) clearTimeout(t);
    lostTimers.clear();
    // Written on the way out as well as on change: a pairing made moments before quit must not be
    // the one that gets lost.
    persist();
    log('stopped');
  }

  ev.start = start;
  ev.stop = stop;
  ev.play = play;
  ev.addSubtitles = addSubtitles;
  ev.command = command;
  ev.announceLast = announceLast;
  ev.confirmPairing = confirmPairing;
  ev.revoke = revoke;
  ev.subtitleSelection = (id, mediaId, epoch) => {
    const want = desired.get(id);
    if (want && want.mediaId === mediaId && want.epoch === (epoch == null ? null : String(epoch)) && typeof want.subtitleTrackId === 'string') return want.subtitleTrackId;
    const live = sessionFor(id), s = live && live.s;
    if (!s || s.mediaId !== mediaId || s.epoch !== (epoch == null ? null : String(epoch))) return 'off';
    const selected = s.tracks && s.tracks.subtitles.find(t => t.selected);
    return selected ? selected.id : 'off';
  };
  ev.profile = (id) => { const live = sessionFor(id); return live ? live.s.profile || null : null; };
  ev.targets = list;
  ev.pending = () => (hub ? targets.pendingFrom({ pending: hub.pending() }) : []);
  ev.beaconPort = () => (beacon && beacon.listening ? beacon.address().port : 0);
  // Test and diagnostics only. The registry holds credentials; nothing should hand this to a
  // renderer or a log.
  ev._registry = () => registry;
  ev._lanForTest = () => lan;
  return ev;
}

module.exports = createReceiverService;
