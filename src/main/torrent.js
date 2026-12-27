'use strict';

// Torrent/magnet streaming (main process). webtorrent 3.x is pure ESM, so it's
// loaded via dynamic import() from this CommonJS module. The torrent layer's only
// job is to expose a localhost HTTP URL (range-supported, served by webtorrent's
// own server) and hand it to the existing player-load path; mpv streams it.

const path = require('path');
const fs = require('fs');
const dns = require('dns');
const { createHash } = require('crypto');
const { app } = require('electron');
const { findMoov, isMp4Name } = require('./mp4-index');             // where the MP4 index actually lives
const { seekWindow, seekReadiness } = require('./seek-window');       // serving a range that has not arrived yet
const { createCriticalAim } = require('./critical-aim');              // who the critical window follows
const storage = require('./torrent-storage');
const { guardTorrentServer } = require('./torrent-http-guard');
const { containedPath } = require('./ipc-validate');
const trackerReplies = require('./tracker-replies');                  // loads webtorrent, with a fault of its tracker library repaired
const { removeDirSync, removeOptions } = require('./remove-dir'); // Windows will not delete a file another program has open

// Opt-in plain-file diagnostic log (set SPRITZ_DEBUG=1 to enable; open /tmp/spritz-torrent.log in Finder).
// Off by default so a public build never writes magnet links / filenames to world-readable /tmp.
// (On Windows the file is in the user's temp folder: see debug-log.js.)
const DBG = !!process.env.SPRITZ_DEBUG;
const TLOG = require('./debug-log').debugLogPath('torrent');
if (DBG) { try { fs.writeFileSync(TLOG, '[torrent] log started ' + new Date().toISOString() + '\n'); } catch (e) {} }
function tlog(m) { if (!DBG) return; const s = '[' + new Date().toISOString().slice(11, 23) + '] ' + m; try { fs.appendFileSync(TLOG, s + '\n'); } catch (e) {} try { console.log('[torrent]', m); } catch (e) {} }

const VIDEO_EXT = /\.(mp4|mkv|webm|mov|avi|m4v|flv|ts|wmv|mpg|mpeg|ogv|m2ts)$/i;
const IGNORE = /sample/i;
const MIN_LEN = 10 * 1024 * 1024; // 10MB — keep short clips/episodes visible (old app used 40MB)
// Episode order: src/renderer/pack-order.js, shared with the window (one collator, built once: a fresh one per
// comparison cost 25 ms against 1 ms on a 1,000-episode pack).

const META_TIMEOUT = 45000;  // no torrent metadata in this long → dead magnet / no peers
const STALL_TIMEOUT = 40000; // metadata OK but zero bytes downloaded this long → no data peers
// A closed torrent's pieces stay only while the disk has this much left beside them: casting the next film may need room.
const KEEP_FREE_BYTES = 10 * storage.RESERVE_BYTES;
const TORRENT_FILE_MAX = 16 * 1024 * 1024; // a .torrent larger than this is not read just to recognise it
// "You stopped here" prefetch (opt-in): an untaken prefetch is dropped after this long.
const PREFETCH_TTL = 10 * 60 * 1000;

// Curated public-tracker announce list, merged into every public magnet/.torrent (webtorrent concats and
// de-dupes, and skips this client-level list for a .torrent flagged private — see getClient). A bare
// info-hash magnet with no trackers relies on DHT alone and often shows "no peers"; these UDP trackers
// widen the swarm enough to actually start + sustain a 4K stream.
// Snapshot of ngosang/trackerslist "best" (refresh occasionally from that repo's trackers_best.txt).
const BEST_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.tracker.cl:1337/announce',
  'udp://open.demonii.com:1337/announce',
  'udp://tracker.openbittorrent.com:6969/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://tracker.tiny-vps.com:6969/announce',
  'udp://explodie.org:6969/announce',
  'udp://tracker.dler.org:6969/announce',
  'udp://opentracker.i2p.rocks:6969/announce',
  'udp://tracker.moeking.me:6969/announce',
  'udp://tracker-udp.gbitt.info:80/announce',
  'udp://tracker.bitsearch.to:1337/announce',
  'https://tracker.tamersunion.org:443/announce',
  'udp://tracker.0x7c0.com:6969/announce'
];

// Buffer just enough of the file head (the container header lives in the first piece) before handing the
// URL to mpv, so mpv's first reads are served from disk instantly. We wait for ONE piece worth, not more —
// over a slow-ramping TCP-only swarm a single 8MB piece already takes ~10-15s, so a bigger prebuffer just
// delays start. The renderer shows the buffering % meanwhile. (Without this, mpv opens on 0 bytes and
// hangs on piece 0.) The timeout is generous so we never hand off a headless URL (that = "never starts").
const PREBUFFER_BYTES = 4 * 1024 * 1024;
const PREBUFFER_TIMEOUT = 50000; // last-resort handoff for a slow-but-alive torrent (STALL_TIMEOUT errors a dead one at 40s)
// Fetching a trailing index is a handful of pieces, but they come from wherever the swarm has them,
// which can be slow. Give it real time — the alternative is a receiver stuck on a grey screen — then
// cast regardless rather than trapping the user in a wait with no way out.
const INDEX_TIMEOUT = 90000;
const HEADER_READ_TIMEOUT = 30000; // one box header; only slow when its piece is not on disk yet
// A receiver seeking into a part of the film that has not downloaded yet. The window is sized in
// seconds of playback for the same reason the readahead is (see buffer-plan.js), and the timeout is
// short on purpose: this runs while a television is holding an open request with nothing arriving
// on it, so failing to a plain blocking read is better than making it wait two minutes.
const SEEK_AHEAD_SECONDS = 20;
const SEEK_TIMEOUT = 25000;
const SEEK_POLL_MS = 200;

// Anyone connected can say "I have piece 399,999,999" of a film with 3,000. WebTorrent believes it: its count of who has what
// becomes that long, and the next time somebody joins or leaves, filling it in uses up all the memory and Spritz closes.
// Such a person is sent away, as other torrent apps do. Before the file list is here the number of pieces is not known, and
// nothing is counted yet.
function refuseBadPieceNumbers(torrent) {
  torrent.on('wire', (wire) => {
    const onHave = wire._onHave;
    wire._onHave = function (index) {
      if (!torrent.pieces.length || index < torrent.pieces.length) return onHave.call(this, index);
      tlog('sent someone away: they say they have piece ' + index + ' of ' + torrent.pieces.length);
      wire.destroy();
    };
  });
}

module.exports = function createTorrent(send, opts = {}) {
  let WT = null, client = null, active = null, server = null, progressTimer = null;
  let metaTimer = null, stallTimer = null, activeFile = null;
  let readyUrl = null, openFile = null; // where the player was told to find activeFile; and activeFile, once it has it open
  let generation = 0, fileGeneration = 0, disposed = false, prebufferTimer = null, bindingListener = null;
  // A quiet prefetch for a film the TV has just been offered (prefetch() below), or null. While `quiet`, nothing
  // about it reaches the window: no picker, no progress, no error. add() for the same torrent adopts it.
  let pre = null; // { src, spec, quiet, t, metaArrived, expiry }
  let upcoming = null; // the episode after the one playing, until its opening has been asked for (fetchAhead below)
  const loadWebTorrent = opts.loadWebTorrent || trackerReplies.loadWebTorrent;
  const sessionPaths = new WeakMap(), sources = new WeakMap(), retiring = new Set();
  // The last torrent the viewer closed, with the pieces it had: { id, dir, torrentFile, bitfield, closed, dropped }, or null.
  // Opening the same one again carries on from them. They used to be deleted at every close, and on 2026-12-22, with one or
  // two people sharing it, one episode's first pieces were fetched five times in nine minutes. One torrent only, until
  // another is opened or Spritz quits.
  let kept = null, keptWatch = null;
  const linkHash = new WeakMap(); // torrent → its info-hash as the link or the .torrent gave it
  const openedAs = new WeakMap(); // torrent → what the viewer opened (identify), for the ones worth keeping
  const hadAlready = new WeakMap(); // torrent → bytes it started with, which say nothing about whether anyone is sharing it
  const pendingReads = new Set();
  const pollTimers = new Set();
  let cleanupFailed = false, lastDiskCheck = 0, spaceWarningFile = null;
  const availableBytes = opts.diskFreeBytes || storage.diskFreeBytes;
  const swarmLog = DBG ? require('./swarm-log')(tlog) : null; // who sends, who holds back, what goes out

  // Never sweep a shared root: another instance or a retiring store may still own it.
  const root = path.join(app.getPath('temp'), 'spritz', 'torrents');
  let instanceDir = null;
  function ensureInstance() {
    if (instanceDir) return instanceDir;
    instanceDir = storage.createInstance(root);
    return instanceDir;
  }
  function checkSpace(file, force = false) {
    if (force && file) spaceWarningFile = null;
    if (!force && Date.now() - lastDiskCheck < 5000) return true;
    lastDiskCheck = Date.now();
    let free;
    const measure = () => { free = availableBytes(ensureInstance()); if (!Number.isFinite(free) || free < 0) throw Error('invalid disk statistics'); };
    try { measure(); if (free < storage.RESERVE_BYTES && kept) { dropKept(); measure(); } }
    catch (e) { cancel(); send('torrent:error', { message: 'Could not check torrent disk space. ' + msg(e) }); return false; }
    if (free < storage.RESERVE_BYTES) {
      cancel(); send('torrent:error', { message: 'Torrent stopped: low disk space. Free at least 1 GiB before retrying.' }); return false;
    }
    const remaining = file && Math.max(0, file.length - (file.downloaded || 0));
    if (file && remaining + storage.RESERVE_BYTES > free && spaceWarningFile !== file) {
      spaceWarningFile = file;
      send('torrent:warning', { message: 'Not enough free disk space to finish this file. Streaming can continue, but will stop if free space falls below 1 GiB.' });
    }
    return true;
  }
  // The removes below are one try each on macOS, as they always were. On Windows a file that a virus
  // scanner or the indexer is reading cannot be deleted, and a film's worth of pieces stayed until
  // the next launch: there they are tried again for a short while (remove-dir.js).
  function cleanInstance() {
    if (instanceDir && disposed && retiring.size === 0 && !cleanupFailed) {
      try { removeDirSync(instanceDir, { fs }); } catch (e) { console.warn('[torrent] cleanup', msg(e)); }
    }
  }
  const roomToKeep = () => { try { return availableBytes(ensureInstance()) > KEEP_FREE_BYTES; } catch (e) { return false; } };
  // A 20 GB film took a quarter of a second to remove, with the whole app waiting. So it is moved aside and removed in the
  // background, unless its space is needed now or Spritz is quitting.
  function removeSession(dir) {
    if (!disposed && roomToKeep()) {
      const gone = path.join(path.dirname(dir), '.gone-' + path.basename(dir));
      try { fs.renameSync(dir, gone); fs.promises.rm(gone, removeOptions()).catch((e) => console.warn('[torrent] cleanup', msg(e))); return; } catch (e) {}
    }
    try { removeDirSync(dir, { fs }); } catch (e) { console.warn('[torrent] cleanup', msg(e)); }
  }
  // What a source is, so that the same one can be recognised later. A .torrent by its contents: another one may have been
  // saved under its name since. Null for a link, which can serve a different torrent tomorrow; those are not kept.
  function identify(src) {
    const hash = hashOf(src);
    if (hash) return 'btih:' + hash;
    if (!path.isAbsolute(String(src))) return null;
    try { return fs.statSync(src).size > TORRENT_FILE_MAX ? null : 'file:' + createHash('sha1').update(fs.readFileSync(src)).digest('hex'); }
    catch (e) { return null; }
  }
  // Called before destroy() empties the torrent. WebTorrent marks a piece only once it has been checked and written, so the
  // list is true even with writes still under way; and it checks a piece of each file against it when it opens them again.
  function keepPieces(torrent) {
    const id = openedAs.get(torrent), have = torrent.bitfield && torrent.bitfield.buffer;
    if (disposed || torrent.destroyed || !id || !torrent.torrentFile || !have || !have.some(Boolean)) return null;
    // WebTorrent rewrites an unusually ordered info dictionary, and then its .torrent carries a hash nobody else knows.
    if (linkHash.get(torrent) !== torrent.infoHash) return null;
    if (!roomToKeep()) { tlog('closed: too little disk space to keep its pieces'); return null; }
    dropKept();
    tlog('closed: keeping its pieces until another torrent is opened');
    kept = { id, dir: sessionPaths.get(torrent), torrentFile: torrent.torrentFile, bitfield: have.slice(), closed: false, dropped: false };
    // A cast of another film can write a copy of it at disk speed, so 10 GiB may be gone in half a minute.
    keptWatch = setInterval(() => { if (!roomToKeep()) dropKept(); }, 5000);
    if (keptWatch.unref) keptWatch.unref();
    return kept;
  }
  // Hands them over: to a torrent being opened again, or to dropKept.
  function takeKept() { const old = kept; kept = null; clearInterval(keptWatch); keptWatch = null; return old; }
  function dropKept() {
    const old = takeKept();
    if (!old) return;
    old.dropped = true;
    if (old.closed) removeSession(old.dir); // still closing: retire() removes it when that is done
  }
  function retire(torrent) {
    if (!torrent || retiring.has(torrent)) return;
    const keeping = keepPieces(torrent);
    retiring.add(torrent);
    let finished = false;
    const done = (err) => {
      if (finished) return;
      finished = true;
      retiring.delete(torrent);
      const dir = sessionPaths.get(torrent);
      if (keeping) keeping.closed = !err; // opened again meanwhile: the folder is the new torrent's now
      if (!err && dir && (!keeping || keeping.dropped)) removeSession(dir);
      if (err) { cleanupFailed = true; console.warn('[torrent] retirement', msg(err)); }
      // A failed close can leave live file handles; retain that instance's files.
      if (!err) cleanInstance();
    };
    // webtorrent self-destroys on a store write failure or a bad .torrent, and destroy() on an
    // already-destroyed torrent returns without calling back: retirement never finished, the session
    // dir leaked and cleanInstance() was blocked for the rest of the session. Its store is already
    // closed, so remove the session dir directly.
    if (torrent.destroyed) { done(null); return; }
    try { torrent.destroy({ destroyStore: !keeping }, done); }
    catch (e) { try { torrent.destroy(done); } catch (other) { done(other); } }
  }
  function clearPrebuffer() {
    clearTimeout(prebufferTimer); prebufferTimer = null;
    if (bindingListener && server) server.server.removeListener('listening', bindingListener);
    bindingListener = null;
  }
  function cancelReads() { for (const cancelRead of [...pendingReads]) cancelRead(); }
  function cancelPolls() { for (const id of pollTimers) clearTimeout(id); pollTimers.clear(); }
  function schedulePoll(fn, ms) {
    const id = setTimeout(() => { pollTimers.delete(id); fn(); }, ms);
    pollTimers.add(id);
  }

  // Which byte ranges of the CURRENTLY-PLAYING file are downloaded, as [start,end] fractions (0..1).
  // Maps the torrent's per-piece bitfield to positions within the file → the renderer paints these on
  // the scrubber so you can see what's safe to seek to. (file-fraction ≈ time-fraction; fine for a viz.)
  function bufferedRanges() {
    const f = activeFile;
    if (!active || !f || !active.bitfield || !active.pieceLength || !f.length) return [];
    const pl = active.pieceLength, fStart = f.offset || 0, fEnd = fStart + f.length;
    const p0 = Math.floor(fStart / pl), p1 = Math.floor((fEnd - 1) / pl);
    const segs = []; let cur = null;
    for (let p = p0; p <= p1; p++) {
      let have = false; try { have = active.bitfield.get(p); } catch (e) {}
      if (have) {
        const a = (Math.max(p * pl, fStart) - fStart) / f.length;
        const b = (Math.min((p + 1) * pl, fEnd) - fStart) / f.length;
        if (cur && b - cur[1] >= 0 && cur[1] >= a - 1e-9) cur[1] = Math.max(cur[1], b); // merge contiguous
        else { cur = [a, b]; segs.push(cur); }
      } else cur = null;
    }
    return segs;
  }

  async function getClient(gen) {
    // Lazy module memo. Concurrent callers may both import, but import() is module-cached, so
    // both assign the identical namespace object — the second write is a no-op in effect.
    // eslint-disable-next-line require-atomic-updates
    if (!WT) WT = (await loadWebTorrent()).default; // ESM → dynamic import; .default export
    if (disposed || gen !== generation) return null;
    if (!client) {
      // Higher peer caps than the default (55) — a 4K/HDR release is ~25 Mbps, which needs many
      // peers to sustain so streaming playback can actually START and not buffer forever.
      // uTP off: utp-native loads, and webtorrent then dials every IPv4 peer over uTP first. uTP's
      // congestion control yields to all other traffic, so the stream starved with peers to spare:
      // measured on the same swarms, uTP-first 16–31 Mbps vs TCP 72–81 Mbps (line rate). See
      // test/torrent-transport.test.js.
      // The public trackers are the client's DEFAULT list, not a per-torrent `announce` option: webtorrent
      // appends a per-torrent list even to a private torrent (BEP 27), but skips the client default list for
      // one, so a private torrent only ever talks to the trackers inside it (and, being private, never DHT/PEX).
      // IPv4 addresses first, for the whole app from here on. The DHT library sends from an IPv4-only socket but takes the
      // first address a name gives, so where IPv6 comes first its opening question went nowhere, unsaid. IPv6 is still
      // tried where the connection can use it. Found by necronehru (#42).
      dns.setDefaultResultOrder('ipv4first');
      client = new WT({ maxConns: 200, dht: true, utp: false, tracker: { announce: BEST_TRACKERS } });
      const owner = client;
      client.on('error', (e) => { if (!disposed && client === owner && active) send('torrent:error', { message: msg(e) }); });
    }
    return client;
  }

  const msg = (e) => String((e && e.message) || e);
  const isPlayable = (f) => VIDEO_EXT.test(f.name) && f.length >= MIN_LEN && !IGNORE.test(f.name);
  const natSort = require('../renderer/pack-order').compare; // by folder, then name, as the window's list

  // Peers actually sending us data right now (vs idle/choked connections) — a truer "will this sustain" signal.
  function activeSenders() {
    try {
      return (active.wires || []).filter((w) => {
        if (!w) return false;
        const ds = typeof w.downloadSpeed === 'function' ? w.downloadSpeed() : w.downloadSpeed;
        return ds > 0;
      }).length;
    } catch (e) { return 0; }
  }

  // Where the critical window is aimed and by whom — the viewer's playhead, or the packager's
  // source-read demand while a packaging run is active. The two positions, the authority rule and
  // the marking all live in critical-aim.js so they can be tested against a fake torrent; this
  // module feeds it facts (setPlayhead from the players; a registerProducer lease per packaging run,
  // fed by the source proxy) and hands it the live torrent on every progress tick.
  //
  // History, so the shape is not undone: the window used to be marked ONCE over the file head at
  // handoff and never moved, so past the prebuffer nothing was urgent and a marginal swarm
  // underran mpv. Then it followed playFrac every tick. Now it follows whoever criticalAuthority
  // says — which for plain playback is still the viewer, exactly as before.
  const aim = createCriticalAim();
  const pace = require('./download-pace').createPace();
  // For the log: the file whose length is known. The player goes on reporting the old film while the next one is fetched, so
  // a length counts only once the player has the file open. The buffer estimate takes the last one it heard.
  let timed = null;
  function setPlayhead(frac, durationSec) {
    if (durationSec > 0 && openFile) timed = openFile;
    aim.setPlayhead(frac, durationSec);
  }
  function refreshCritical() { aim.refresh(active, activeFile); }

  // Contiguous downloaded bytes ahead of the play head: the runway before playback starves.
  // Reuses bufferedRanges(), which already merges contiguous pieces — a gap ends the runway, since
  // playback stops at the first missing piece no matter how much sits beyond it.
  function bytesAheadOfPlayhead() {
    const f = activeFile;
    if (!f || !f.length) return null;
    const playFrac = aim.viewerFrac();
    const seg = bufferedRanges().find(([a, b]) => playFrac >= a - 1e-9 && playFrac < b);
    return seg ? (seg[1] - playFrac) * f.length : 0;
  }

  // Where the swarm's effort is actually going. webtorrent's piece picker rotates between equal
  // priority selections, so two selections at the same priority split the peer request slots between
  // them — and a cast reading from the middle of a file while a stale selection still points at the
  // front would starve the half that matters, at a healthy-looking aggregate speed. Reading the
  // private _selections is deliberate: there is no public view of this, and inferring it from
  // download speed is exactly the guesswork that has cost this project days.
  function logSelections() {
    if (!DBG || !active) return;
    try {
      const items = (active._selections && active._selections._items) || active._selections || [];
      const desc = (Array.isArray(items) ? items : []).map((x) =>
        ((x.from + (x.offset || 0)) + '-' + x.to + '/p' + x.priority + (x.isStreamSelection ? 's' : ''))).join(' ');
      if (desc && desc !== lastSelDesc) { tlog('selections: ' + desc); lastSelDesc = desc; }
    } catch (e) {}
  }
  let lastSelDesc = null;

  function emitProgress() {
    if (!active || (!(activeFile && activeFile.progress >= 1) && !checkSpace(activeFile))) return;
    refreshCritical();
    if (upcoming && activeFile && activeFile.progress >= 1) fetchAhead();
    logSelections();
    if (swarmLog && activeFile) swarmLog.tick(active, { file: activeFile, need: timed === activeFile ? activeFile.length / aim.duration() : 0, complete: activeFile.progress >= 1 });
    const ahead = bytesAheadOfPlayhead();
    // Reported, not acted on. Knowing "this stalls in about 20 seconds" is worth telling the user;
    // reacting by widening the urgent set would add contention exactly when the swarm is short of
    // it, which is the wrong direction.
    // The pace of the last half minute of this file, against this file's own length (download-pace.js).
    const health = pace.health({
      file: activeFile, downloaded: activeFile ? activeFile.downloaded : 0, instantBps: active.downloadSpeed,
      bufferedBytesAhead: ahead, durationSec: aim.duration(), timedFile: timed, now: Date.now()
    });
    send('torrent:progress', {
      peers: active.numPeers, senders: activeSenders(), speed: active.downloadSpeed,
      downloaded: active.downloaded, length: active.length, progress: active.progress, fileProgress: activeFile ? activeFile.progress : null,
      buffered: bufferedRanges(), // [[startFrac,endFrac],…] of the playing file — drawn on the scrubber
      health // {known, risk, secondsBuffered, sustainable, secondsToEmpty}
    });
    // Stall watch: once any bytes flow, the torrent is alive — cancel the stall timer.
    if (fetchedAny(active)) endStall();
  }

  // The pieces that must be here before the player is given the file, and how many of them are not.
  function headEndOf(torrent, file) { return Math.min(file._endPiece + 1, file._startPiece + Math.max(1, Math.ceil(PREBUFFER_BYTES / torrent.pieceLength))); }
  function missingFromHead(torrent, file) {
    let missing = 0;
    for (let p = file._startPiece, end = headEndOf(torrent, file); p < end; p++) { let h = false; try { h = torrent.bitfield.get(p); } catch (e) {} if (!h) missing++; }
    return missing;
  }

  function startServerAndPlay(file) {
    clearPrebuffer();
    cancelReads();
    cancelPolls();
    if (!checkSpace(file, true)) return;
    const torrent = active, selection = ++fileGeneration;
    if (!torrent || !torrent.files.includes(file)) return;
    activeFile = openFile = readyUrl = null;
    const current = () => !disposed && active === torrent && selection === fileGeneration;
    // Only local readers reach WebTorrent. TVs use lanserver's token-scoped proxy.
    const fresh = !server;
    if (!server) {
      server = client.createServer();
      guardTorrentServer(server, () => active && activeFile ? { infoHash: active.infoHash, path: activeFile.path } : null);
      if (DBG) require('./torrent-read-diagnostics').observeTorrentReads(server.server, { log: facts => tlog('source-http ' + JSON.stringify(facts)) });
      server.server.listen(0, '127.0.0.1');
    } // once, reused
    const go = () => {
      bindingListener = null;
      if (!current()) return;
      // One range deselect, not file.deselect() per file: each call is a full synchronous wire update
      // (no requestIdleCallback in Node), so a pack with thousands of files paid that thousands of times
      // per pick. A covering non-stream remove clears every non-stream selection, same as the loop did.
      try { active.deselect(0, active.pieces.length - 1); } catch (e) {}
      // deselect never touches STREAM selections. mpv's read of the episode being left stays open until
      // torrent:ready hands it the new URL, and that read holds a priority-1 stream selection over the rest
      // of the old file, which trySelectWire walks before the new file's p0 head: switching episodes
      // mid-play sat on the spinner until PREBUFFER_TIMEOUT. Drop those selections but leave the reads
      // open (destroying them would show mpv an early EOF before the handoff); when the read closes its
      // own exact-match remove finds nothing. The chosen file's own reads (a re-select) keep theirs.
      for (const f of active.files) {
        if (f === file) continue;
        for (const it of f._iterators || []) { try { active._deselect(it._startPiece, it._endPiece, true); } catch (e) {} }
      }
      try { file.select(); } catch (e) {} // stream this file; webtorrent's sequential strategy downloads in order
      activeFile = file; // remember for the buffered-ranges viz
      aim.reset();       // new file — the old play position and any producer demand mean nothing now
      // Mark the head CRITICAL so piece 0 is fetched with top urgency (deselect-all otherwise leaves it
      // competing) and mpv's header read is instant once we hand off.
      const headEnd = headEndOf(active, file);
      try { active.critical(file._startPiece, headEnd - 1); } catch (e) {}
      const port = server.server.address().port;
      const rel = file.streamURL ||
        ('/webtorrent/' + active.infoHash + '/' + file.path.split(/[/\\]/).map(encodeURIComponent).join('/')); // either separator: a pack's path is pack\file on Windows
      const url = 'http://localhost:' + port + rel;
      tlog('prebuffer start: "' + file.name + '" head=' + (headEnd - file._startPiece) + 'pc pieceLen=' + active.pieceLength + ' freshServer=' + fresh + ' port=' + port);
      // Hand to mpv once the head is on disk (instant open), or after PREBUFFER_TIMEOUT regardless.
      const t0 = Date.now();
      let readied = false;
      // Deliberately no "fetch the tail" select here. The whole file is already selected at priority
      // 0, and webtorrent merges any range inside it into one whole-file selection at the higher
      // priority, still walked head-first: the tail never came early, and the background download
      // rose to priority 1, splitting peer slots with mpv's own reads. When mpv needs MKV Cues or a
      // tail moov it reads them itself, which makes its own priority-1 stream selection.
      const ready = (why) => { if (readied) return; readied = true; readyUrl = url; tlog('READY after ' + (Date.now() - t0) + 'ms (' + why + ') peers=' + active.numPeers + ' speed=' + Math.round(active.downloadSpeed / 1024) + 'KB/s -> ' + url); send('torrent:ready', { url }); };
      const check = () => {
        if (readied || !current() || activeFile !== file) return; // superseded (file switch / cancel)
        const total = headEnd - file._startPiece, have = total - missingFromHead(active, file);
        send('torrent:progress', { peers: active.numPeers, senders: activeSenders(), speed: active.downloadSpeed,
          downloaded: active.downloaded, length: active.length, progress: active.progress, fileProgress: activeFile ? activeFile.progress : null, buffered: bufferedRanges(), buffering: total ? have / total : 1 });
        if (have >= total) return ready('head ready');
        if (Date.now() - t0 > PREBUFFER_TIMEOUT) return ready('timeout, head ' + have + '/' + total);
        prebufferTimer = setTimeout(check, 300);
      };
      check();
    };
    if (server.server.listening) go();
    else { tlog('server not listening yet — waiting for bind'); bindingListener = go; server.server.once('listening', go); }
  }

  async function add(src) {
    if (disposed) return;
    // Resume (or the same torrent opened on the Mac) after a prefetch: keep what it fetched.
    if (pre && pre.t && active === pre.t && sameTorrent(src, pre.src)) return adopt();
    return startAdd(src, null);
  }

  async function startAdd(src, spec) {
    const id = identify(src);
    cancel();
    const sameAgain = () => !!(kept && id && kept.id === id);
    if (!spec && !sameAgain()) dropKept(); // a quiet prefetch is not the viewer opening something else
    if (spec) pre = { src, spec, quiet: true, t: null, metaArrived: false, expiry: null };
    const quiet = () => !!(pre && pre.quiet && (pre.t === null || pre.t === active));
    const gen = generation;
    let sessionDir = null;
    try {
      tlog((spec ? 'prefetch ' : 'add ') + String(src).slice(0, 70) + (active ? ' (replacing an active torrent)' : ''));
      if (!spec && !checkSpace(null, true)) return;
      const c = await getClient(gen);
      if (!c || disposed || gen !== generation) return;
      const again = sameAgain() ? takeKept() : null;
      if (again) tlog('opened again: carrying on from the pieces already here');
      sessionDir = again ? again.dir : fs.mkdtempSync(path.join(ensureInstance(), 'session-'));
      // No metadata in META_TIMEOUT → dead magnet (no reachable peers/trackers). Without
      // this the renderer just sits on "connecting…" forever with no feedback.
      metaTimer = setTimeout(() => {
        if (gen !== generation || disposed) return;
        if (quiet()) { tlog('prefetch: no metadata in time — dropped'); cancel(); return; }
        console.error('[torrent] metadata timeout');
        send('torrent:error', { message: 'No peers found — could not fetch torrent info. The magnet may be dead or your network is blocking it.' });
        cancel();
      }, META_TIMEOUT);
      let metadataReady = false;
      // Pieces are already stored on disk. A twenty-piece read cache can duplicate
      // hundreds of MiB for large-piece 4K torrents alongside the player caches.
      // deselect: webtorrent otherwise selects the whole torrent on metadata, so a season pack sitting
      // in the file picker downloaded in piece order (episode 1, extras) before anything was chosen,
      // and a picker left open could fill the disk to the reserve. go() selects the chosen file.
      // Opened again: its own .torrent, so a magnet's file list is not asked of the swarm a second time either. What this
      // link names itself is added, because another link to the same film may know people the first one did not. (A private
      // torrent opened from a magnet uses the DHT until its file list says it is private; opened again, that is known.)
      const named = (key) => [...String(src).matchAll(/[?&]([a-z.]+?)(?:\.\d+)?=([^&]+)/g)].filter((m) => m[1] === key).flatMap((m) => { try { return [decodeURIComponent(m[2])]; } catch (e) { return []; } });
      const t = c.add(again ? again.torrentFile : src, { path: sessionDir, storeCacheSlots: 0, deselect: true, ...(again && { bitfield: again.bitfield, announce: named('tr'), urlList: named('ws') }) }, (torrent) => {
        if (gen !== generation || disposed || metadataReady) return;
        metadataReady = true;
        if (again) hadAlready.set(torrent, torrent.downloaded);
        if (metaTimer) { clearTimeout(metaTimer); metaTimer = null; }
        if (pre && pre.quiet && (pre.t === null || pre.t === torrent)) { pre.metaArrived = true; prefetchPieces(torrent, pre.spec); return; }
        publishMetadata(torrent);
      });
      function publishMetadata(torrent) {
        const playable = torrent.files.filter(isPlayable).slice().sort(natSort);
        tlog('metadata "' + torrent.name + '" files=' + torrent.files.length + ' playable=' + playable.length + ' peers=' + torrent.numPeers);
        send('torrent:metadata', {
          name: torrent.name,
          files: torrent.files.map((f, i) => ({ index: i, name: f.name, path: String(f.path || f.name).split(path.sep).join('/'), length: f.length, playable: isPlayable(f) }))
        });
        progressTimer = setInterval(() => { if (gen === generation && active === torrent) emitProgress(); }, 1000);
        if (playable.length === 1) { armStall(torrent, playable[0]); startServerAndPlay(playable[0]); }
        else if (playable.length === 0) send('torrent:error', { message: 'No playable video found in this torrent.' });
        // >1 → wait for selectFile from the renderer's file picker
      }
      refuseBadPieceNumbers(t);
      if (pre && pre.src === src) pre.publish = publishMetadata;
      // webtorrent emits 'error' only from _destroy(err): the torrent is already dead. Sending the error
      // alone left `active` on the corpse, with the progress poll and stall timer reading it until a
      // cancel arrived — and main refuses the renderer's torrent:cancel while a cast is live. Retire it
      // here, as the metadata timeout does; the renderer's later cancel finds nothing to do.
      t.on('error', (e) => {
        if (gen !== generation || active !== t || disposed) return;
        tlog('ERROR ' + msg(e));
        if (!quiet()) send('torrent:error', { message: msg(e) });
        cancel();
      });
      t.on('warning', (e) => { if (gen === generation && active === t) console.warn('[torrent] warn', msg(e)); });
      // Additive diagnostics only (the timeout-driven error path above is unchanged): webtorrent fires
      // noPeers per announce source (dht/tracker/lsd) when that source returns nobody — logs help tell a
      // dead magnet apart from a slow-tracker/healthy-DHT start without waiting the full 40-45s timers.
      t.on('noPeers', (announceType) => { if (gen === generation && active === t) tlog('noPeers via ' + announceType); });
      // Last-add-wins is the intended behaviour: adding a second torrent replaces the first,
      // which is what cancel()/teardown() rely on.
      // eslint-disable-next-line require-atomic-updates
      active = t;
      sessionPaths.set(t, sessionDir); sources.set(t, src);
      if (swarmLog) swarmLog.follow(t);
      if (id && (!spec || again)) openedAs.set(t, id);
      if (t.infoHash) linkHash.set(t, t.infoHash); else t.once('infoHash', () => linkHash.set(t, t.infoHash));
      if (again) t.once('infoHash', () => { for (const peer of named('x.pe')) t.addPeer(peer); });
      if (spec && pre && pre.src === src && pre.t === null) pre.t = t;
    } catch (e) {
      if (sessionDir) removeSession(sessionDir);
      if (disposed || gen !== generation) return;
      clearTimeout(metaTimer); metaTimer = null;
      console.error('[torrent] add err', msg(e));
      if (quiet()) { pre = null; return; }
      send('torrent:error', { message: msg(e) });
    }
  }

  // ---- "You stopped here" prefetch (opt-in setting, off by default) ----
  // A cold start is ~2 s of metadata plus ~7–9 s for the first piece while peer connections ramp up
  // (measured 2026-12-18); nothing in the request strategy shortens it, so the only lever is starting
  // before the press. Fetch the file's first piece and the piece at the resume point, nothing else, and
  // keep quiet about it. Only from an idle engine: never displaces something the viewer opened.
  function hashOf(src) {
    const m = /xt=urn:btih:([0-9a-z]+)/i.exec(String(src || ''));
    return m ? m[1].toLowerCase() : null;
  }
  function sameTorrent(a, b) {
    const ha = hashOf(a), hb = hashOf(b);
    return ha && hb ? ha === hb : String(a) === String(b);
  }
  // What the keyframe probe before a resume reads (lanserver REMOTE_KEYFRAME_WINDOW_SEC, plus a second of
  // margin), and how much of the file's end holds its index.
  const PROBE_WINDOW_SEC = 13, PROBE_INDEX_BYTES = 4 * 1024 * 1024, PROBE_MARGIN = 0.02;
  function prefetchPieces(torrent, spec) {
    const f = torrent.files[spec.fileIndex];
    if (!f) { tlog('prefetch: no file ' + spec.fileIndex + ' — dropped'); cancel(); return; }
    try { torrent.deselect(0, torrent.pieces.length - 1); } catch (e) {}
    const head = f._startPiece, pl = torrent.pieceLength, base = f.offset || 0;
    const pieceAt = (sec) => {
      const frac = spec.durationSec > 0 ? Math.min(1, Math.max(0, sec / spec.durationSec)) : 0;
      return Math.min(f._endPiece, Math.max(head, Math.floor((base + frac * f.length) / pl)));
    };
    const at = pieceAt(spec.positionSec);
    // Before playing from the resume point the Mac asks ffprobe for the keyframe before it (lanserver
    // keyframeProbeArgs): it reads the file's index at the end (Matroska Cues; an MP4 moov there too), then
    // the PROBE_WINDOW_SEC before the resume point. Neither was prefetched, and the probe waited on the swarm
    // until it was killed at 15 s (LG, 2026-12-21: Resume 24 s with this prefetch). Fetch both now.
    // Time maps to bytes only roughly: the bitrate varies. On the LG (2026-12-21, E08 at 10:09) the estimate put the
    // window at pieces 911–912 and the probe read 913–914. So a margin of PROBE_MARGIN of the file on each side.
    const margin = spec.positionSec > 0 ? Math.max(1, Math.ceil(f.length * PROBE_MARGIN / pl)) : 0;
    const windowFrom = Math.max(head, (spec.positionSec > 0 ? pieceAt(spec.positionSec - PROBE_WINDOW_SEC) : at) - margin);
    const windowTo = Math.min(f._endPiece, at + margin);
    const indexFrom = Math.max(head, Math.floor((base + Math.max(0, f.length - PROBE_INDEX_BYTES)) / pl));
    const pieces = new Set([head]);
    for (let pc = windowFrom; pc <= windowTo; pc++) pieces.add(pc);
    if (spec.positionSec > 0) for (let pc = indexFrom; pc <= f._endPiece; pc++) pieces.add(pc);
    // critical() alone fetches nothing: webtorrent only requests selected pieces (measured 2026-12-18, a
    // 15 s prefetch left the head undownloaded). Select each piece, then mark it critical for urgency.
    const list = [...pieces].sort((a, b) => a - b);
    for (const pc of list) {
      try { torrent.select(pc, pc, 1); } catch (e) {}
      try { torrent.critical(pc, pc); } catch (e) {}
    }
    tlog('prefetch: "' + f.name + '" pieces ' + list.join(',') + ' (head, probe window, resume, index; resume at ' + Math.round(spec.positionSec || 0) + 's)');
  }
  function adopt() {
    const p = pre;
    clearTimeout(p.expiry);
    pre = null;
    const id = identify(p.src);
    if (id) openedAs.set(p.t, id); // the viewer's now
    dropKept();
    tlog('add: adopting the prefetched torrent' + (p.metaArrived ? '' : ' (metadata still on its way)'));
    // Metadata already in: publish it now, as a fresh add would have. Otherwise the metadata callback
    // finds no quiet prefetch and publishes it itself.
    if (p.metaArrived && typeof p.publish === 'function') p.publish(p.t);
  }
  async function prefetch({ src, fileIndex, positionSec, durationSec } = {}) {
    if (disposed || active || pre || !src || !Number.isInteger(fileIndex) || fileIndex < 0) return false;
    // Quietly: a low disk is a reason not to prefetch, not an error for the viewer.
    try { const free = availableBytes(ensureInstance()); if (!(free > storage.RESERVE_BYTES * 2)) return false; } catch (e) { return false; }
    const spec = { fileIndex, positionSec: Number(positionSec) || 0, durationSec: Number(durationSec) || 0 };
    await startAdd(src, spec);
    const mine = pre;
    if (!mine || mine.src !== src || !mine.t || active !== mine.t) { if (mine && mine.src === src && !mine.t) pre = null; return false; }
    mine.expiry = setTimeout(() => { if (pre === mine) { tlog('prefetch: not taken in ' + (PREFETCH_TTL / 60000) + ' min — dropped'); cancel(); } }, PREFETCH_TTL);
    return true;
  }

  // Metadata arrived but if no bytes ever download, there are no data peers — warn. Armed when a
  // file is selected, not at metadata: the torrent starts with nothing selected, so a pack waiting in
  // the picker downloads nothing and would read as dead after STALL_TIMEOUT.
  // Opened again, what was already here proves nothing about the swarm: only new bytes do. But the error closes the film, so
  // it is for a film that has not opened. One that has (opened) plays what is here and then waits, like any other. Not from
  // the play position: that is time against bytes, minutes out, and a TV need not report it.
  const fetchedAny = (torrent) => torrent.downloaded > (hadAlready.get(torrent) || 0);
  function endStall() { clearTimeout(stallTimer); stallTimer = null; }
  function armStall(torrent, file) {
    endStall(); // the wait of the episode picked before is not this one's
    if (fetchedAny(torrent)) return;
    const gen = generation;
    stallTimer = setTimeout(() => {
      if (gen === generation && active === torrent && !fetchedAny(active) && !(file.progress >= 1)) { // all here: nobody is needed
        console.error('[torrent] stalled — 0 bytes');
        send('torrent:error', { message: 'Connected but no data is downloading — no seeders available for this torrent.' });
      }
    }, STALL_TIMEOUT);
  }

  // The Mac's player, or a TV, has `url` open. The player may still be reporting the episode before.
  function opened(url) { if (url && url === readyUrl) { openFile = activeFile; endStall(); } }

  // `next`: the episode after this one, when the window knows it (not in a shuffled queue).
  function selectFile(index, next) {
    if (!active || !active.files[index]) return;
    upcoming = Number.isInteger(next) ? active.files[next] || null : null;
    armStall(active, active.files[index]); startServerAndPlay(active.files[index]);
  }

  // Changing episode took 8 to 32 s (2026-12-22, on the TV), most of it waiting for the next file's first pieces and for
  // its index, at the very end of the file, while the torrent had been idle for half an hour. So once the episode
  // playing is all here, fetch the next one's first minute and its index, and nothing else. Picking any episode
  // deselects everything first, so this never competes with one the viewer opened.
  const AHEAD_SEC = 60;
  function fetchAhead() {
    if (!opts.mayFetchAhead || !opts.mayFetchAhead()) return; // a setting, off by default (main.js); asked again on the next tick
    const f = upcoming, pl = active.pieceLength, base = f.offset || 0; upcoming = null;
    if (f.progress >= 1) return;
    // A minute by the length of the episode playing: the next one is about as long. Nobody has said: 45 minutes.
    const head = Math.max(PREBUFFER_BYTES, f.length * Math.min(1, AHEAD_SEC / (aim.duration() || 2700)));
    // Quietly: too little room is a reason not to fetch ahead, not an error for the viewer.
    try { if (!(availableBytes(ensureInstance()) > storage.RESERVE_BYTES * 2 + head + PROBE_INDEX_BYTES)) return; } catch (e) { return; }
    const headTo = Math.min(f._endPiece, Math.floor((base + head - 1) / pl));
    const indexFrom = Math.max(f._startPiece, Math.floor((base + f.length - PROBE_INDEX_BYTES) / pl));
    tlog('ahead: "' + f.name + '" pieces ' + f._startPiece + '-' + headTo + ' and ' + indexFrom + '-' + f._endPiece);
    try { active.select(f._startPiece, headTo, 1); active.select(indexFrom, f._endPiece, 1); } catch (e) {}
  }

  // Read a byte range out of the active file. Small reads only — this exists to fetch box headers.
  function readRange(file, start, length, timeout = HEADER_READ_TIMEOUT) {
    return new Promise((resolve, reject) => {
      let s;
      try { s = file.createReadStream({ start, end: start + length - 1 }); } catch (e) { return reject(e); }
      const bufs = [];
      let settled = false, to = null;
      const finish = (err) => {
        if (settled) return;
        settled = true; clearTimeout(to); pendingReads.delete(cancelRead);
        if (err) { try { s.destroy(); } catch (_) {} reject(err); }
        else resolve(Buffer.concat(bufs));
      };
      const cancelRead = () => finish(new Error('source read cancelled'));
      pendingReads.add(cancelRead);
      to = setTimeout(() => finish(new Error('read timed out')), timeout);
      s.on('data', (b) => { if (!settled) bufs.push(b); });
      s.on('error', finish);
      s.on('end', () => finish());
      s.on('close', () => finish(new Error('source read closed before completion')));
    });
  }

  // Make sure a cast can actually start.
  //
  // Playing locally hides this problem: mpv seeks to wherever the index is and waits. A receiver
  // cannot, and neither can the transcoder feeding it — without the index nothing demuxes, so not a
  // single byte reaches the TV and it sits on its idle screen looking like a hang. When the index is
  // at the end of the file (see mp4-index.js) and the torrent has only downloaded the front, that is
  // exactly what happens.
  //
  // So before casting, find the index and fetch it. Deliberately NOT a blanket "download the tail":
  // that was tried in June and reverted, because making every first play wait on distant pieces
  // stalled startup over a cold swarm. This runs only on the cast path, only for MP4-family files,
  // and only fetches when the index is genuinely out of reach — a front-loaded file returns
  // immediately, having read two box headers.
  function ensureIndexForCast(cb) {
    const file = activeFile, t = active;
    const selection = fileGeneration;
    const current = () => !disposed && active === t && activeFile === file && selection === fileGeneration;
    // The renderer's "<TV> isn't responding" watchdog was counting this wait (up to INDEX_TIMEOUT, after
    // header reads of up to HEADER_READ_TIMEOUT each) as the TV's, and fired while the TV was fine and
    // the index was still downloading. Say when the wait starts and ends, on every way out of it.
    let waiting = false;
    const waited = () => { if (waiting) { waiting = false; send('cast-event', { type: 'index-wait', waiting: false }); } };
    const done = (why) => { waited(); if (!current()) return; tlog('cast index: ' + why); try { cb(); } catch (e) {} };
    if (!t || !file) return done('no active torrent — nothing to do');
    if (!isMp4Name(file.name)) return done('not an MP4 container — skipped');
    waiting = true; send('cast-event', { type: 'index-wait', waiting: true });
    // One deadline for the lookup and the fetch together. The fetch used to start its own
    // INDEX_TIMEOUT clock only after findMoov finished, and findMoov can make up to MAX_BOXES header
    // reads of up to HEADER_READ_TIMEOUT each — on a slow swarm a cast could sit for many minutes
    // before "casting anyway". Each header read now waits at most for what is left of the deadline.
    const t0 = Date.now();
    const left = () => t0 + INDEX_TIMEOUT - Date.now();
    const readHeader = (off, len) => {
      if (!current()) return Promise.reject(new Error('source changed'));
      if (left() <= 0) return Promise.reject(new Error('index deadline passed'));
      return readRange(file, off, len, Math.min(HEADER_READ_TIMEOUT, left()));
    };
    findMoov(readHeader, file.length).then((moov) => {
      if (!current()) return waited();
      if (!moov) return done(left() <= 0 ? 'index lookup timed out — casting anyway' : 'index not located — casting anyway');
      if (moov.atFront) return done('index is at the front — nothing to fetch');
      const pl = t.pieceLength, base = file.offset || 0;
      const from = Math.floor((base + moov.offset) / pl);
      const to = Math.floor((base + moov.offset + moov.size - 1) / pl);
      const have = () => { let n = 0; for (let p = from; p <= to; p++) { let h = false; try { h = t.bitfield.get(p); } catch (e) {} if (h) n++; } return n; };
      const total = to - from + 1;
      if (have() >= total) return done('index already downloaded (' + total + ' pieces)');
      tlog('cast index: at byte ' + moov.offset + ' (' + Math.round(moov.size / 1048576) + 'MB, pieces ' + from + '-' + to + ') — fetching before cast');
      send('toast', { message: 'Fetching the file index before casting…' });
      // Pull the index with a read stream over exactly its bytes. This used to be t.select(from, to, 1)
      // plus t.critical(from, to), and neither moved the tail: the whole file is already selected at
      // priority 0, so webtorrent merged the range back into one whole-file selection walked
      // head-first, and the next progress tick wiped the critical marks. The toast showed and the TV
      // sat idle until the sequential download reached the tail or INDEX_TIMEOUT ran out. A read
      // stream gets its own stream selection, which webtorrent never merges, so only these pieces
      // are raised. Released on done, timeout and cancel so it does not outlive the wait.
      let pull = null;
      const release = () => { waited(); pendingReads.delete(release); if (pull) { try { pull.destroy(); } catch (e) {} pull = null; } };
      try {
        pull = file.createReadStream({ start: moov.offset, end: moov.offset + moov.size - 1 });
        pull.on('error', () => {});
        pull.resume();
        pendingReads.add(release);
      } catch (e) { pull = null; }
      const poll = () => {
        if (!current()) return release();
        const n = have();
        if (n >= total) { release(); return done('index ready after ' + (Date.now() - t0) + 'ms'); }
        if (left() < 0) { release(); return done('index fetch timed out at ' + n + '/' + total + ' pieces — casting anyway'); }
        schedulePoll(poll, 400);
      };
      poll();
    }).catch((e) => done('index lookup failed (' + e.message + ') — casting anyway'));
  }

  // Make a byte range the receiver just asked for actually arrive.
  //
  // This is ensureIndexForCast aimed at a seek target instead of at the moov box, and it is the one
  // thing standing between a still-downloading torrent and a working scrubber. webtorrent would
  // eventually serve the read on its own — it selects the pieces and blocks — but unprioritised it
  // queues behind the sequential readahead, and a television gives up long before the bytes land.
  //
  // byteStart — an offset within the FILE, which is what a Range header carries.
  // Calls back with true once the read can proceed, or false on timeout. False is not fatal: the
  // caller forwards the request anyway and lets webtorrent block, which is exactly what happens
  // today. This only ever makes the wait shorter.
  function ensureBytes(byteStart, cb) {
    const file = activeFile, t = active;
    const selection = fileGeneration;
    const current = () => !disposed && active === t && activeFile === file && selection === fileGeneration;
    const done = (ok, why) => { if (!current()) return; tlog('seek: ' + why); try { cb(ok); } catch (e) {} };
    if (!t || !file) return done(false, 'no active torrent');
    const mediaDuration = aim.duration();
    const bps = mediaDuration > 0 ? file.length / mediaDuration : 0;
    const win = seekWindow({
      byteStart,
      fileOffset: file.offset || 0,
      fileLength: file.length,
      pieceLength: t.pieceLength,
      aheadBytes: bps > 0 ? bps * SEEK_AHEAD_SECONDS : t.pieceLength * 4
    });
    if (!win) return done(false, 'byte ' + byteStart + ' is not a seekable offset in this file');
    const have = (p) => { try { return t.bitfield.get(p); } catch (e) { return false; } };
    const ready = () => seekReadiness({ at: win.at, end: win.end, have });

    if (ready().ready) return done(true, 'byte ' + byteStart + ' already downloaded (pieces ' + win.at + '-' + win.end + ')');

    // Move the VIEWER's play head, because this IS the viewer: the only caller is the DLNA proxy
    // relaying a television's ranged GET (main.js onSeekBytes), and the proxy fires it for viewer
    // reads only — a packager's reads arrive as producer demand through its lease and never
    // come here. So moving the playhead is the honest record of a viewer seek, not an
    // impersonation; and it is still what keeps the tick from re-aiming at where the receiver used
    // to be, since with no active producer the tick follows the viewer.
    aim.setPlayhead(byteStart / file.length, mediaDuration);

    tlog('seek: byte ' + byteStart + ' needs pieces ' + win.at + '-' + win.end + ' — prioritising');
    // Deliberately no t.select(win.at, win.end, 1) here. The window lies inside the whole-file p0
    // selection, and webtorrent merges it into one whole-file selection at p1, still walked from the
    // first missing head piece: the window came no sooner, and for the rest of the session the
    // background download split peer slots with the TV's own read (same as the handoff tail select
    // removed in 7e22248). The TV's GET, forwarded in parallel, makes its own p1 stream selection
    // starting at this byte; that is the pull, and the critical marking below protects it.
    try { if (Array.isArray(t._critical)) t._critical.length = 0; } catch (e) {}
    try { t.critical(win.at, win.end); } catch (e) {}

    const t0 = Date.now();
    const poll = () => {
      if (!current()) return;
      const r = ready();
      if (r.ready) return done(true, 'ready after ' + (Date.now() - t0) + 'ms (' + r.contiguous + '/' + r.total + ' pieces)');
      if (Date.now() - t0 > SEEK_TIMEOUT) return done(false, 'timed out at ' + r.contiguous + '/' + r.total + ' pieces — forwarding anyway');
      schedulePoll(poll, SEEK_POLL_MS);
    };
    poll();
  }

  // Where the finished download of a file is on disk, or null while any of it is missing (credits.js reads its end).
  function completeFile(src, fileIndex) {
    if (!active || !sameTorrent(src, sources.get(active))) return null;
    const f = fileIndex === null ? activeFile : active.files && active.files[fileIndex];
    return f && f.progress >= 1 ? containedPath(sessionPaths.get(active), f.path) : null;
  }

  function cancel() {
    if (pre) { clearTimeout(pre.expiry); pre = null; }
    generation++; fileGeneration++;
    clearPrebuffer();
    cancelReads();
    cancelPolls();
    if (progressTimer) { clearInterval(progressTimer); progressTimer = null; }
    if (metaTimer) { clearTimeout(metaTimer); metaTimer = null; }
    endStall();
    const old = active;
    active = null; // invalidate callbacks before destruction can emit events
    if (swarmLog && old) swarmLog.end(old); // while its connections are still there to count
    retire(old);
    activeFile = upcoming = null;
    aim.reset();
    spaceWarningFile = null; lastDiskCheck = 0;
  }

  function teardown() {
    disposed = true;
    cancel();
    dropKept();
    try { if (server) server.close(); } catch (e) {} // close server BEFORE client.destroy (avoid EADDRINUSE)
    try { if (client) client.destroy(); } catch (e) {}
    server = null; client = null;
    cleanInstance();
  }

  // The packager's side of the critical window: one lease per packaging run (lanserver
  // createOwnedSource). Its noteSourceRead takes the source proxy's observations of that run's reads,
  // setActive is the run's lifecycle, dispose ends it. aimState is for the log: who is in charge,
  // where everyone is, what was marked.
  return { add, prefetch, dropPrefetch: () => { if (pre) cancel(); }, selectFile, opened, cancel, teardown, setPlayhead, ensureIndexForCast, ensureBytes, completeFile,
    registerProducer: () => {
      const lease = aim.registerProducer();
      let lastLog = 0;
      const logPriority = force => {
        if (!DBG || !force && Date.now() - lastLog < 1000) return;
        lastLog = Date.now();
        tlog('owned-source-priority ' + JSON.stringify(aim.state()));
      };
      return {
        noteSourceRead: o => { lease.noteSourceRead(o); refreshCritical(); logPriority(false); },
        setActive: active => { lease.setActive(active); refreshCritical(); logPriority(true); },
        dispose: () => { lease.dispose(); refreshCritical(); logPriority(true); }
      };
    },
    aimState: () => aim.state() };
};
