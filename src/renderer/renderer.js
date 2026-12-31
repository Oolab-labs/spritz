'use strict';

// M2 player controller. Reproduces the old mpv-player.js + player-surface.js +
// player.js event/control semantics, collapsed into one dispatcher driven by the
// addon's event pump (window.soda.player.onEvent). All control input goes out
// through window.soda.player.* (→ IPC → main → addon).

const $ = (sel, root = document) => root.querySelector(sel);
// Where the app is running: 'darwin' or 'win32', from the preload. It decides what a local path looks like
// (local-path.js). Anything else, or nothing, is treated as the Mac.
const PLATFORM = typeof soda.platform === 'string' ? soda.platform : '';

function toPlayerTime(s) {
  if (!isFinite(s) || s < 0) s = 0;
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return (h > 0 ? h + ':' : '') + mm + ':' + String(sec).padStart(2, '0');
}
const paint = (el, pct) => el.style.setProperty('--p', Math.max(0, Math.min(100, pct)) + '%');
function prettyBytes(n) {
  if (!n || n < 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return (i === 0 ? n : n.toFixed(1)) + ' ' + u[i];
}
function isTorrentSrc(s) {
  s = String(s).trim();
  return /^(magnet:|stream-magnet:)/i.test(s) || /\.torrent$/i.test(s.split('?')[0]);
}
// http(s) URL pointing at a direct media file/stream (mpv opens it) vs a site page (needs yt-dlp)
function isDirectMedia(u) {
  try { return /\.(mp4|mkv|webm|mov|avi|m4v|flv|ts|wmv|mpg|mpeg|ogv|m3u8|mpd|m2ts|mp3|aac|flac|wav|ogg|opus)$/i.test(new URL(u).pathname); }
  catch (e) { return false; }
}

// ---- elements ----
const home = $('#home'), player = $('#player'), controls = $('#controls'), spinner = $('#spinner');
const seek = $('#seek'), curEl = $('.current'), totEl = $('.total');
const playpause = $('#playpause'), icPause = $('.pause', playpause), icPlay = $('.play', playpause), icReplay = $('.replay', playpause);
const stopBtn = $('#stop'), fsBtn = $('#fullscreen'), icFsEnter = $('.fs-enter'), icFsLeave = $('.fs-leave');
const volGroup = $('#volgroup'), muteBtn = $('#mute'), volSlider = $('#vol'), icVolOn = $('.vol-on'), icVolOff = $('.vol-off');
const openBtn = $('#open-file'), debug = $('#debug');
const btnAudio = $('#btn-audio'), btnSubs = $('#btn-subs'), menuAudio = $('#menu-audio'), menuSubs = $('#menu-subs');
const btnTune = $('#btn-tune'), btnPlaylist = $('#btn-playlist'), menuPlayback = $('#menu-playback'), menuPlaylist = $('#menu-playlist');
const btnPrev = $('#btn-prev'), btnNext = $('#btn-next'), playerTitle = $('#player-title');
const qualityEl = $('#quality'), subAddBtn = $('#sub-add');
const audioList = menuAudio.querySelector('.list'), subList = menuSubs.querySelector('.list');

// ---- state ----
const st = {
  loaded: false, duration: 0, currentTime: 0, paused: true, ended: false,
  seeking: false, dragging: false, volume: 1, muted: false, vw: 0, vh: 0,
  hwdec: 'auto-copy', fs: false, subDelay: 0, audioDelay: 0
};
// engine: 'mpv' (local) or 'airplay' (casting). Plus AirPlay availability flags.
let engine = 'mpv', routesAvailable = false, castable = false, pickerShown = false, torrentActive = false;
// The Cast button paints only once the whole script has run (its state reads lets declared far below).
let castIconsReady = false, castBtnState = null;
// True while main holds an AirPlay start until the remux reaches the Mac's position ('preparing').
let airPreparing = false;
let playbackTargetIntent = 0;
function setPlaybackEngine(value) { clearErrorStop(); ++playbackTargetIntent; engine = value; applyRouteHints(); paintNext(); }
function subtitleOwner() { return { source: sourceIntent, target: playbackTargetIntent }; }
function ownsSubtitle(owner) { return owner.source === sourceIntent && owner.target === playbackTargetIntent; }
let currentKey = null, currentTitle = '', lastSaveT = 0, resumeTimer = null, resumeReady = false; // watch-history / resume
let lastRemotePos = 0, lastRemoteDur = 0; // the TV's last reported place, for flushProgress() during a cast
// pendingResume: the source a Continue Watching card opened, resumed without asking.
// resumeFloor: a resume offer's position; no history save goes below it until the user seeks, or the film plays on a TV.
let pendingResume = null, pendingFresh = null, resumeFloor = 0;
// filmOpening: currentKey was asked for and has neither loaded, failed nor been stopped. Read with !resumeReady, which
// ends the wait. currentKey alone says nothing: it outlives a Stop, and is set before anything is open.
let filmOpening = false;
// The TV's request being served, and how it is told what became of it.
const tvRequest = SpritzTvRequest.create((id, answer) => { soda.receiver.command(id, 'answer', answer).catch(() => {}); });
let sourceIntent = 0, folderIntent = 0;
let errorStopTimer = null, errorStopSerial = 0;
function clearErrorStop() {
  ++errorStopSerial;
  if (errorStopTimer !== null) clearTimeout(errorStopTimer);
  errorStopTimer = null;
}
function scheduleErrorStop(delay) {
  clearErrorStop();
  const source = sourceIntent, target = playbackTargetIntent, serial = errorStopSerial;
  errorStopTimer = setTimeout(() => {
    if (serial !== errorStopSerial) return;
    errorStopTimer = null;
    if (source === sourceIntent && target === playbackTargetIntent) stop();
  }, delay);
}
let detachedQueueSource = null;
let playQueue = [], qIndex = -1, currentLocalPath = null, advancing = false; // playlist / queue / next-episode
// mpvLive: mpv has a file loaded (file-loaded seen, its end-file not yet). replacingLive: a new source was asked
// for while one was live, so the end-file mpv sends for the old one is the replace, not a Stop (see dispatch).
let mpvLive = false, replacingLive = false;
let torrentQueue = [], torrentIdx = -1; // multi-file torrent (episodes) — playlist switches via selectFile
// torrentBase: the magnet being played. pendingTorrentFile: the episode a Continue Watching card asked for.
let torrentBase = null, pendingTorrentFile = null;
let sponsorSegments = [], skipSponsors = true; // SponsorBlock (YouTube)

const showSpinner = () => spinner.classList.remove('hidden');
// Cast/DLNA handoff watchdog. Picking a device shows the spinner and fires a one-way IPC; every
// path that resolves it depends on the main process emitting an event back. A device that accepts
// the TCP connection but never answers (an LG renderer wedged in TRANSITIONING/701 does exactly
// this — even Stop times out) produces no event at all, so the spinner spins forever with no way
// out. Arm a timer on the click; any hideSpinner() disarms it, since that means we stopped waiting.
// The wait must outlast main's own worst case for the route, or a slow TV that is about to answer (or that
// main is about to hand back to the Mac) gets told it isn't responding. Chromecast: 12 s connect, one wake
// (arp up to 2 s, then 4 s) and 12 s again is 30 s, plus transcode startup. DLNA is longer: Stop 10 s, then
// SetAVTransportURI 20 s, Play 20 s, a 2 s grace and GetTransportInfo 2.5 s is 54.5 s (dlna.js SOAP_TIMEOUT),
// so the flat 45 s this used to be could fire on an LG that was still working through it.
const CAST_WATCHDOG_MS = 45000;
const DLNA_WATCHDOG_MS = 70000;
// Before main talks to a Chromecast about a still-downloading torrent MP4 it may wait for the file's index
// (torrent.ensureIndexForCast: box-header reads of up to 30 s each, then up to 90 s fetching it). That wait
// is not the TV's, but the watchdog counted it, so a slow swarm got "<TV> isn't responding" while the TV was
// fine. Main reports the wait ('index-wait'), the watchdog holds for it and then gives the TV its full budget.
// The hold has its own long limit so a lost end report cannot leave the spinner up forever.
const CAST_INDEX_HOLD_MS = 300000;
let castWatchdog = null, castWatchdogFor = null;
function clearCastWatchdog() { if (castWatchdog) { clearTimeout(castWatchdog); castWatchdog = null; } }
function holdCastWatchdog(waiting) {
  if (!castWatchdog || !castWatchdogFor) return; // nothing pending (or given up): do not revive it
  const { what, ms } = castWatchdogFor;
  if (!waiting) return armCastWatchdog(what, ms);
  clearTimeout(castWatchdog); // still non-null, so hideBufferSpinner keeps the spinner during the hold
  castWatchdog = setTimeout(() => armCastWatchdog(what, ms), CAST_INDEX_HOLD_MS);
}
function armCastWatchdog(what, ms = CAST_WATCHDOG_MS) {
  clearCastWatchdog();
  castWatchdogFor = { what, ms };
  castWatchdog = setTimeout(() => {
    castWatchdog = null;
    spinner.classList.add('hidden');
    toast(what + ' isn’t responding — it may be busy or asleep. Try again, or restart the TV.', 6000, 'warning');
    flashCastError();
  }, ms);
}
const hideSpinner = () => { clearCastWatchdog(); spinner.classList.add('hidden'); };
// mpv's own events (a fresh frame, the end of a cache pause or a seek, the stop that hands the film to the
// TV) say nothing about whether the TV answered, so they must not end that wait. Casting from active
// playback, mpv plays on while main resolves the cast: every frame's time-pos went through hideSpinner(),
// disarming the watchdog within one frame, so a wedged TV again got no message at all.
const hideBufferSpinner = () => { if (!castWatchdog) spinner.classList.add('hidden'); };
function showIcon(which) { // 'pause' | 'play' | 'replay'
  icPause.classList.toggle('hidden', which !== 'pause');
  icPlay.classList.toggle('hidden', which !== 'play');
  icReplay.classList.toggle('hidden', which !== 'replay');
}

// ---- buffering watchdog: if time-pos stalls while playing, show the spinner ----
let bufTimer = null;
let lastSeekPaint = 0; // throttles the scrubber/clock repaint away from mpv's frame-rate time-pos
let posSeq = 0;        // bumped on every time-pos event — lets the async check below notice that
                       // fresh events arrived while it was awaiting (see the race note there)
function armBufferWatchdog() {
  hideBufferSpinner();
  clearTimeout(bufTimer);
  // Snapshot what this check is reasoning about. st.currentTime is mutated by incoming events, so
  // reading it again after an await compares the present against itself and always looks stalled.
  const posAtArm = st.currentTime, seqAtArm = posSeq;
  bufTimer = setTimeout(async () => {
    // A receiver cast pauses mpv, but receiver-mode dispatch drops that pause, so st.paused still says
    // "playing": the check armed by the last local frame drew a spinner over the whole cast. The TV owns
    // playback then; the local watchdog has nothing to report.
    if (engine === 'receiver') return;
    if (st.paused || st.ended || !st.loaded) return;
    // "No time-pos for 800ms" is not the same as "playback stalled". Delivery of these events
    // pauses periodically while mpv plays on perfectly, so ask the player where it really is.
    if (engine === 'mpv') {
      let stat = null;
      try { stat = await soda.player.stat(); } catch (e) {}
      // THE RACE: that await gives the event loop a turn, and the backlog of time-pos events that
      // built up during the stall flushes first. They advance st.currentTime and hide the ring;
      // then this resumes, sees mpv's position equal to the position it just caught up to, and
      // concludes "stalled" — drawing a ring that the next event erases ~40ms later. That flicker
      // WAS the reported bug. Comparing against the snapshot, and bailing out if any event
      // arrived, makes the decision immune to what happened while awaiting.
      if (posSeq !== seqAtArm) return;                            // caught up → never stalled
      if (stat && typeof stat.timePos === 'number') {
        if (stat.paused) return;                                  // paused behind our back
        if (stat.timePos - posAtArm > 0.25) return;               // it moved: we were the slow one
      }
      if (st.paused || st.ended || !st.loaded) return;            // state may have moved meanwhile
    }
    if (posSeq !== seqAtArm) return;
    showSpinner();
  }, 800);
}

// ---- the single event dispatcher (addon → here) ----
function dispatch(ev) {
  if (engine === 'receiver') return; // local clock must not overwrite the TV remote
  if (ev.type === 'file-loaded') {
    st.loaded = true; st.ended = false; advancing = false; // next item is up; re-enable auto-advance
    mpvLive = true; replacingLive = false;
    closeUpNext(); releaseTvUpNext(); // a file opened over the card (drag-drop, Finder, magnet): the held TV goes home
    // loadfile starts PLAYING, so playback is active by definition here. This used to pass
    // !st.paused, but st.paused starts true and is only ever written by mpv's `pause`
    // property-change — which fires solely on a CHANGE. On the normal autoplay path pause is
    // already false, so no event ever arrived to correct it, and this announced "not playing" for
    // the whole file, leaving the renderer eligible for background throttling while playing.
    // (Found while chasing the spurious buffering ring. Measurement later pinned that symptom on
    // the race in armBufferWatchdog, not on this — but announcing the wrong state is still wrong.)
    st.paused = false;
    try { soda.player.playbackActive(true); } catch (e) {}
    home.classList.add('hidden'); player.classList.remove('hidden');
    btnSubs.classList.remove('hidden');
    // Keep the peers/speed pill alive while a torrent is STILL DOWNLOADING — that's exactly when
    // you want to know whether the swarm can sustain playback. armIdle() already fades it in and
    // out with the control bar, so it only shows on hover and never sits over a clean picture.
    // (It used to be hidden here "for good", which made that whole hover path dead code.)
    if (torrentActive) torrentStatus.classList.remove('hidden', 'controls-hidden');
    else torrentStatus.classList.add('hidden'); // plain local file → no pill
    if (st.subDelay !== 0) soda.player.setSubDelay(st.subDelay); // mpv resets delays per file
    if (st.audioDelay !== 0) soda.player.setProperty('audio-delay', st.audioDelay);
    $('#sub-delay-val').textContent = fmtDelay(st.subDelay); $('#audio-delay-val').textContent = fmtDelay(st.audioDelay);
    hideSpinner(); armIdle(); refreshAir();
    const resumed = maybeOfferResume(); handBackAfterLoad(); updateNowPlaying();
    // After the resume decision: the TV starts where the film resumes, not at 0:00; only for the file that loaded. The
    // hand-off is read then too, since the TV may ask during that read. (A pack switch keeps sourceIntent, not the key.)
    const handIntent = sourceIntent, handKey = currentKey;
    resumed.then((at) => { if (receiverAdvanceId && handIntent === sourceIntent && handKey === currentKey) return continueOnReceiver(at); });
    return;
  }
  // end-file reason: 0=EOF (genuine finish) vs 2=STOP / 5=REDIRECT (replace/stop) — authoritative
  // Next, Prev, a queue item or a dropped file over a playing one is a `loadfile ... replace`, and mpv ends the
  // replaced file with reason STOP. Taken as a Stop, showEnded() exited fullscreen and left Replay on the button
  // for the whole new file, so the next Space restarted it from 0. Only the one end-file of the file being
  // replaced is skipped: a new file that then fails to load still ends on Replay.
  if (ev.type === 'end-file') {
    const replaced = replacingLive; replacingLive = mpvLive = false;
    if (replaced && ev.reason !== 0) return;
    onEnded(ev.reason === 0); return;
  }
  if (ev.type !== 'property-change') return;

  const { name, value } = ev;
  switch (name) {
    case 'duration':
      if (typeof value === 'number') {
        st.duration = value; seek.max = value || 100;
        totEl.textContent = toPlayerTime(value); curEl.textContent = '0:00';
        updateNowPlaying();
        filmLength = { key: currentKey, sec: value }; refreshNext();
      }
      break;
    case 'time-pos':
      posSeq++; // see armBufferWatchdog: proves an event landed, even if the value is unchanged
      if (typeof value === 'number' && !st.seeking) {
        st.currentTime = value; // exact, every event — history/resume/cast handoff read this
        handBackTime(value);
        // mpv observes time-pos UNTHROTTLED, so this arrives at frame rate. Writing the slider,
        // its --p custom property and the time label on every frame means 24-60 style/layout/paint
        // cycles per second stacked on top of video compositing, which is felt as UI lag. The
        // display only needs to look smooth: repaint at ~10Hz and let st.currentTime stay exact.
        const nowMs = performance.now();
        if (!st.dragging && (nowMs - lastSeekPaint >= 100)) {
          lastSeekPaint = nowMs;
          seek.value = value;
          paint(seek, st.duration ? value / st.duration * 100 : 0);
          curEl.textContent = toPlayerTime(value);
        }
        // SponsorBlock: jump past any sponsor/intro/etc. segment containing the playhead
        if (skipSponsors && sponsorSegments.length && engine === 'mpv' && !st.seeking) {
          const seg = sponsorSegments.find((s) => value >= s.start && value < s.end - 0.3);
          if (seg) { soda.player.seek(seg.end); showSponsorToast(seg.cat); }
        }
        // persist resume position every ~5s of local playback — but only AFTER the resume
        // offer has read the old position (else we'd clobber it with ~0s on reload)
        saveProgress(value);
      }
      // Only a real position may arm the stall check. mpv reports null when it stops (Stop, the stop that
      // hands the film to a TV, end of file); arming on that left an 800ms check on a player that was no
      // longer playing, which no later time-pos could cancel, so it drew the buffering spinner after stop.
      // (posSeq above still bumps, so a check armed by the last real frame bails out as before.)
      if (typeof value === 'number') { armBufferWatchdog(); paintNext(); }
      break;
    case 'pause':
      if (!st.ended && st.paused !== value) showIcon(value ? 'play' : 'pause');
      st.paused = !!value;
      if (!value) handBackPlayed();
      // Keep the renderer un-throttled only while something is actually playing (see
      // player:playbackActive in main). Paused or stopped, a backgrounded window can throttle.
      try { soda.player.playbackActive(!st.paused && st.loaded); } catch (e) {}
      // Paused, the display may sleep. Only stop() and showEnded() let go of the lock before, so a MacBook left on a
      // paused film never slept its display (and that assertion blocks idle sleep too). Only a film playing here:
      // a cast holds the lock for the TV, Stop already let it go, and Replay takes it back itself.
      if (engine === 'mpv' && st.loaded && !st.ended) { if (st.paused) soda.power.unblock(); else soda.power.block(); }
      if (st.paused) { controls.classList.remove('idle'); document.body.style.cursor = 'default'; }
      updateNowPlaying();
      break;
    case 'seekable':
      if (value) seek.disabled = false;
      break;
    case 'seeking':
      if (value) showSpinner(); else { hideBufferSpinner(); st.seeking = false; }
      break;
    case 'paused-for-cache':
      value ? showSpinner() : hideBufferSpinner();
      break;
    case 'eof-reached':
      // completion is driven by the end-file event's reason (above); avoid double-firing here
      break;
    case 'dwidth': st.vw = value || 0; updateQuality(); break;
    case 'dheight': st.vh = value || 0; updateQuality(); break;
    case 'hwdec-current': if (typeof value === 'string' && value) st.hwdec = value; break;
    case 'track-list': try { onTrackList(JSON.parse(value || '[]')); } catch (e) { console.error('[track-list]', e && e.stack || e); } break;
    case 'aid': setActiveTrack(audioList, value); break; // track-list doesn't re-fire on selection
    case 'sid': setActiveTrack(subList, value); break;
  }
  // NOT updateDebug() here. This runs on every property-change, so with the overlay open it fired
  // an async soda.diag() IPC round-trip per time-pos — ~60 a second, each one snapshotting the cast
  // list, DLNA list and torrent stats in the main process. The overlay for diagnosing stutter was
  // itself loading the main thread that playback renders on. It refreshes on its own 1s interval
  // while visible, and Ctrl+D paints it immediately; per-event refresh bought nothing.
}

function onEnded(genuine) {
  if (genuine && advancing) return; // a stray end-file during a handoff must not double-advance
  // The film before ran out while the one asked for is still opening (a torrent, a site link): that is not this one's
  // end. It used to remove this one's saved place, and to count it as open, so a TV picked then got the film before.
  if (genuine && typeof filmOpening !== 'undefined' && filmOpening && !resumeReady) return;
  // Only a genuine EOF (eof-reached property) clears resume + auto-advances; the end-file
  // EVENT also fires on stop/replace, which must not count as finishing the file.
  if (genuine && currentKey) soda.history.remove(currentKey, true); // finished → no resume next time
  // Handing the film to a TV stops mpv, and that stop can land after the overlay is up: the film moved, it did
  // not end, so the controls stay as the TV route set them (it was showing Replay over AirPlay playback).
  // Same while a Chromecast/DLNA handoff is still connecting: main stops mpv before the TV answers, and
  // showEnded() here would put Replay up and disarm the cast watchdog (see hideBufferSpinner).
  if (!genuine && (engine !== 'mpv' || castWatchdog)) return;
  if (!genuine) { showEnded(); return; }
  const t = nextTarget();
  if (t === 'folder') { // ask the folder for the next episode, then offer it
    // Finished now, not when fsSiblings answers: a Stop or quit in between ran flushProgress(), which only checks
    // st.ended, and wrote the file just removed above back to history at ≈ its duration (back in Continue Watching).
    advancing = true; st.ended = true; paintNext();
    askFolderNext((next) => offerUpNext({ title: titleFromSrc(next), from: 'folder', go: () => routeSource(next, false, { autoNext: true }) }), () => showEnded());
    return;
  }
  if (!t) { showEnded(); return; }
  if (t.loop) { advancing = true; goNext(t); return; } // repeat-one: no card, it is the same file again
  offerUpNext(t);
}
// The finished state: Replay, controls up. Also reached later when a folder lookup finds no next episode.
function showEnded() {
  advancing = false; tvAdvance = null; // not going on: a TV that finished the last file is let go
  releaseTvUpNext();
  if (filmOpening) tvRequest.end('open'); // it never opened
  if (filmOpening && !resumeReady) receiverAdvanceId = null; // and no TV waits for it: the next film opened is not sent there unasked
  st.ended = true; filmOpening = false; showIcon('replay'); hideSpinner(); paintNext();
  controls.classList.remove('idle'); document.body.style.cursor = 'default';
  if (st.fs) soda.fullscreen.toggle();
  // Nothing is playing now, so the display may sleep. Only stop() let go of the lock before, so a Mac left on
  // Replay never slept its display. Every way back into playback takes it again (Replay, a cast, another file).
  soda.power.unblock();
}

// ---- Up Next: a short countdown before an automatic next item ----
// The end of a file used to roll straight into the next one. A card now names it and counts down, and Cancel
// (or any key, or a click on the video) keeps you on Replay. After STILL_AFTER automatic advances with no input
// for STILL_IDLE_MS it asks "Still watching?" instead and plays nothing until asked. That is on by default
// (Settings can turn it off): otherwise a torrent season keeps downloading all night.
const UPNEXT_SECONDS = 8, STILL_AFTER = 3, STILL_IDLE_MS = 90 * 60 * 1000;
const UPNEXT_FROM = { torrent: 'Next in this torrent', queue: 'Next in your queue', folder: 'Next in this folder' };
const upNextEl = $('#upnext'), upNextKicker = $('#upnext-k'), upNextName = $('#upnext-name'), upNextFrom = $('#upnext-s'),
  upNextGo = $('#upnext-go'), upNextGoLabel = $('#upnext-go-label'), upNextFill = $('#upnext-fill'), upNextCancel = $('#upnext-cancel');
let upNext = null, autoAdvances = 0, lastInputAt = Date.now();
// A TV route (AirPlay, DLNA) finished the file: what keeps the next item on that TV. Run only when the next item
// is actually taken (decided 2026-12-08: those routes show the card too), so Cancel leaves the TV alone.
let tvAdvance = null;
// The Spritz TV app that just finished, held on its ended film while the card counts down, so the card can show
// there too (design A, 2026-12-09). Before this the TV was sent home at once and only the Mac showed the card.
let tvUpNext = null;
function sendTvUpNext(fields) {
  if (tvUpNext) soda.receiver.command(tvUpNext, 'upnext', fields).catch(() => {});
}
// Not going on with this TV: send it home, as finishing did before.
function releaseTvUpNext() {
  const id = tvUpNext; tvUpNext = null;
  if (id) soda.receiver.command(id, 'stop').catch(() => {});
}
// The viewer answered on the TV remote: the same as the button on the Mac.
function tvUpNextChoice(ev) {
  if (!ev) return;
  if (!upNext && ev.choice === 'play') { tvNextPress(ev); return; } // no card up: its Next episode button
  if (!upNext || ev.receiverId !== tvUpNext) return;
  if (ev.choice === 'play') { tvRequest.begin(ev.receiverId, 'upnext', ev.req); acceptUpNext(false); }
  else if (ev.choice === 'cancel') { if (upNext.still) { closeUpNext(); releaseTvUpNext(); stop(); } else cancelUpNext(); }
}
function goNext(t) { const tv = tvAdvance; tvAdvance = null; if (tv) tv(); t.go(); }
function noteInput() { lastInputAt = Date.now(); autoAdvances = 0; }
// The TV remote was used on the Spritz TV app playing for this Mac (or holding its Up Next card): someone is
// watching, as much as a key pressed here. Another TV on the network says nothing about who is watching this.
function tvRemoteActivity(ev) {
  if (!ev) return;
  if ((activeReceiver && activeReceiver.id === ev.receiverId) || (tvUpNext && tvUpNext === ev.receiverId)) noteInput();
}
function idleText(ms) { const m = Math.floor(ms / 60000); return m >= 60 ? Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') + ' min' : m + ' min'; }
function offerUpNext(t) {
  closeUpNext();
  advancing = true; st.ended = true; showIcon('replay'); hideSpinner(); controls.classList.remove('idle'); paintNext();
  const idle = Date.now() - lastInputAt;
  const still = settings.stillWatching !== false && autoAdvances >= STILL_AFTER && idle >= STILL_IDLE_MS;
  upNext = { t, still, left: UPNEXT_SECONDS, intent: sourceIntent, timer: null };
  upNextEl.classList.toggle('still', still);
  upNextKicker.textContent = still ? 'Up next · ' + t.title : 'Up next';
  upNextName.textContent = still ? 'Still watching?' : t.title;
  upNextName.title = still ? '' : t.title;
  upNextFrom.textContent = still ? autoAdvances + ' episodes in a row, no key pressed for ' + idleText(idle) + '. Paused until you choose.' : (UPNEXT_FROM[t.from] || '');
  upNextGoLabel.textContent = still ? 'Keep watching' : 'Play now · ' + UPNEXT_SECONDS;
  upNextCancel.textContent = still ? 'Stop' : 'Cancel';
  upNextFill.style.width = still ? '0%' : countdownWidth(UPNEXT_SECONDS);
  upNextEl.classList.remove('hidden');
  if (still) upNextGo.focus(); else upNext.timer = setInterval(tickUpNext, 1000);
  upNext.tv = { title: t.title, detail: upNextFrom.textContent, seconds: UPNEXT_SECONDS, still };
  sendTvUpNext(Object.assign({ left: UPNEXT_SECONDS }, upNext.tv));
}
// The bar shows the seconds already counted, including the one on the label: 1/8 at 8, full at 1.
function countdownWidth(left) { return ((UPNEXT_SECONDS - left + 1) / UPNEXT_SECONDS * 100) + '%'; }
function tickUpNext() {
  if (!upNext) return;
  if (upNext.intent !== sourceIntent) { closeUpNext(); tvAdvance = null; releaseTvUpNext(); return; } // something else was opened meanwhile
  upNext.left -= 1;
  if (upNext.left <= 0) { acceptUpNext(true); return; }
  upNextGoLabel.textContent = 'Play now · ' + upNext.left;
  upNextFill.style.width = countdownWidth(upNext.left);
  sendTvUpNext(Object.assign({}, upNext.tv, { left: upNext.left }));
}
function closeUpNext() {
  if (!upNext) return;
  clearInterval(upNext.timer); upNext = null; upNextEl.classList.add('hidden');
}
function acceptUpNext(auto) {
  if (!upNext) return;
  const t = upNext.t; closeUpNext();
  // The TV keeps its ended film until the next one loads over it; only its card goes.
  if (tvUpNext) { sendTvUpNext({ close: true }); tvUpNext = null; }
  if (auto) autoAdvances++; else noteInput();
  advancing = true; goNext(t);
}
function cancelUpNext() { if (!upNext) return; closeUpNext(); showEnded(); }
function upNextKey(e) {
  noteInput();
  if (!upNext || (e.target && e.target.closest && e.target.closest('#upnext'))) return; // the card's own buttons
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.key === 'Enter') acceptUpNext(false);
  else if (!upNext.still) cancelUpNext(); // "Still watching?" waits for a real answer
}
function upNextPointer(e) {
  noteInput();
  const inside = (sel) => e.target && e.target.closest && e.target.closest(sel);
  if (!upNext || inside('#upnext')) return;
  if (inside('.controls')) { closeUpNext(); advancing = false; tvAdvance = null; releaseTvUpNext(); return; } // Replay / Next / Stop act on their own
  if (!upNext.still) cancelUpNext();
}
// Capture phase, so the countdown sees input before the player's own shortcuts act on it.
for (const [type, fn] of [['keydown', upNextKey], ['mousedown', upNextPointer]]) document.addEventListener(type, fn, true);
upNextGo.addEventListener('click', () => acceptUpNext(false));
upNextCancel.addEventListener('click', () => { if (upNext && upNext.still) { closeUpNext(); releaseTvUpNext(); stop(); } else cancelUpNext(); });

// ---- Next episode button (2026-12-22, mockup next-episode-button) ----
// Up from the start of the credits: in the player, or beside Stop casting while AirPlay, Google Cast or DLNA plays the
// film. The Spritz TV app shows its own and is told the second beforehand. It never goes on by itself: the Up Next card
// still comes at the very end.
const nextEl = $('#nextep'), nextWord = $('#nextep-w'), castNext = $('#cast-next'), castNextWord = $('#cast-next-w');
let nextOffer = null, nextAsk = 0; // { key, title, queue, sec } for the film now playing; null: nothing follows it
let nextHidden = null, nextPainted = ''; // the film it was put away for with ×; what is on screen now
let filmLength = null; // { key, sec }: mpv's length for the film it opened
// What follows, with the folder asked: { title, from, go } or null. Not through askFolderNext(), which would cancel a
// Next press asking the same. A film on repeat is followed by itself, which is no next one.
async function nextItem() {
  const t = nextTarget();
  if (t !== 'folder') return t && !t.loop ? t : null;
  const info = await soda.fsSiblings(currentLocalPath).catch(() => null), next = info && info.next;
  return next ? { title: titleFromSrc(next), from: 'folder', go: () => routeSource(next, false, { autoNext: true }) } : null;
}
// The film, what follows it, or what is known about its credits changed.
async function refreshNext() {
  const ask = ++nextAsk, key = currentKey, title = currentTitle, dur = filmLength && filmLength.key === key ? filmLength.sec : 0;
  if (nextHidden !== key) nextHidden = null;
  let offer = null;
  if (key && dur > 0) {
    const next = await nextItem(), at = next ? await soda.credits.at(key, dur, title).catch(() => null) : null;
    if (ask !== nextAsk) return; // asked again since: that answer counts
    // Credits not found, in this file or its season: the last minute, or the last tenth of something short. A
    // shuffled queue only decides at the press, so no name.
    if (next) offer = { key, title: settings.shuffle && next.from !== 'folder' ? '' : next.title, queue: next.from === 'queue', sec: typeof at === 'number' ? at : Math.max(dur * 0.9, dur - 60) };
  }
  nextOffer = offer; paintNext(); tellTvNext();
}
soda.credits.onFound(() => refreshNext());
// Every tick of the clock comes here, so it only touches the page when something changes.
function paintNext() {
  const o = nextOffer, at = engine === 'mpv' ? st.currentTime : lastRemoteAt;
  const up = !!o && o.key === currentKey && o.key !== nextHidden && !st.ended && at >= o.sec;
  const where = !up || engine === 'receiver' ? '' : engine === 'mpv' ? 'player' : 'cast', state = where && where + o.queue;
  if (state === nextPainted) return;
  nextPainted = state;
  if (where) nextWord.textContent = castNextWord.textContent = o.queue ? 'Play next' : 'Next episode';
  nextEl.classList.toggle('hidden', where !== 'player');
  castNext.classList.toggle('hidden', where !== 'cast');
}
// Once per change. A TV that was never offered anything needs no word that nothing follows.
function tellTvNext() {
  const r = activeReceiver, o = nextOffer && nextOffer.key === currentKey ? nextOffer : null;
  if (!r || (!o && !r.nextTold)) return;
  const word = o ? { mediaId: r.mediaId, sec: o.sec, title: o.title, queue: o.queue } : { mediaId: r.mediaId, none: true }, said = JSON.stringify(word);
  if (said === r.nextTold) return;
  r.nextTold = said; soda.receiver.command(r.id, 'nextbutton', word).catch(() => {});
}
// Pressed here. What follows is looked up now, so a queue or folder changed since is followed.
async function pressNext() {
  const intent = sourceIntent, on = engine, t = await nextItem();
  if (intent !== sourceIntent || on !== engine) return; // something else was opened, or the film went to or left a TV
  if (!t) { refreshNext(); return; }
  if (on !== 'mpv') leaveCastForNext();
  t.go();
}
// The next film goes back to the same TV once it is castable, as after a film that finished there. The cast is left
// first: the TV going quiet while that film opens must not read as "The TV stopped".
function leaveCastForNext() {
  st.currentTime = lastRemoteAt; // this film keeps the TV's place, not where the cast began
  if (engine === 'chromecast') castAdvanceHost = castHost; else if (engine === 'dlna') dlnaAdvanceRef = dlnaRef; else airplayAdvance = true;
  if (engine === 'airplay') exitCasting(); else exitChromecast();
}
// Pressed on the Spritz TV app, while the film still plays there: as CH+ twice (tvEpisode).
async function tvNextPress(ev) {
  const r = activeReceiver;
  if (!r || r.id !== ev.receiverId || !ev.mediaId || ev.mediaId !== r.mediaId) return;
  const t = await nextItem();
  if (activeReceiver !== r) return; // the film left that TV meanwhile
  if (!t) { tvRequest.refuse(r.id, 'upnext', 'changed', ev.req); return; }
  noteInput();
  leaveReceiver(false, true);
  receiverAdvanceId = r.id; tvRequest.begin(r.id, 'upnext', ev.req);
  t.go();
}
// Return is the button's while it is up, unless a dialog or a menu is open.
function nextTakesReturn() {
  return !nextEl.classList.contains('hidden') && [...document.querySelectorAll('.modal, .menu')].every((m) => m.classList.contains('hidden'));
}
$('#nextep-go').addEventListener('click', pressNext);
castNext.addEventListener('click', pressNext);
$('#nextep-no').addEventListener('click', () => { nextHidden = currentKey; paintNext(); });
// ---- end Next episode button ----

// ---- resume playback (per-source position, offered for a few seconds) ----
const resumeBtn = $('#resume-btn'), resumeTime = $('#resume-time');
function titleFromSrc(s) {
  try {
    if (/^magnet:/i.test(s)) { const m = s.match(/dn=([^&]+)/i); return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : 'Torrent'; }
    if (/^https?:\/\//i.test(s)) { const u = new URL(s); return (decodeURIComponent(u.pathname.split('/').pop() || '') || u.hostname).replace(/\.[^.]+$/, ''); }
    // A Windows path: its last part, as it is. ("\\" separates there, and a file's name is not percent-encoded.)
    if (PLATFORM === 'win32' && SpritzLocalPath.isLocalPath(s, PLATFORM)) return SpritzLocalPath.baseName(s, PLATFORM).replace(/\.[^.]+$/, '');
    const name = s.split('/').pop() || s; // a path is not encoded: "100% Wolf.mkv" is its name
    return (/^file:/i.test(s) ? decodeURIComponent(name) : name).replace(/\.[^.]+$/, '');
  } catch (e) { return ''; }
}
async function maybeOfferResume() {
  const owner = subtitleOwner(), key = currentKey;
  let direct = pendingResume === key; pendingResume = null;
  let fresh = typeof pendingFresh !== 'undefined' && pendingFresh === key; // "Start over" from the TV: no offer to resume here
  if (fresh) pendingFresh = null;
  if (!currentKey || engine !== 'mpv') { resumeReady = true; return; }
  let e = null; try { e = await soda.history.get(key); } catch (err) {}
  if (!ownsSubtitle(owner) || currentKey !== key || engine !== 'mpv') return;
  resumeReady = true; // saving may now resume (we've read the old position)
  // The TV's Resume or Start over can arrive during that read (carryOnFromTv).
  if (pendingResume === key) { direct = true; fresh = false; pendingResume = null; }
  else if (typeof pendingFresh !== 'undefined' && pendingFresh === key) { fresh = true; pendingFresh = null; }
  if (fresh) return 0;
  if (!e || !e.pos || handBackNote && handBackNote.moving) return; // moving: it is at its place already, on its way to another screen
  const dur = e.dur || st.duration || 0; // its own length, saved with the place: st.duration can still be the film before's
  // On its way to a Spritz TV (CH+, Episodes, Next episode, Up next) nobody sees an offer here, and the TV's saves would
  // write over the place: it starts there, as a card that said "Resume" does. Not in its credits, known or guessed: an
  // episode left with Next episode would come back at its end.
  const going = !direct && typeof handOffTo === 'function' && !!handOffTo();
  if (e.pos < 30 || (dur && e.pos > dur - 20) || (!direct && e.finished === 'known') || (going && e.finished)) return; // skip if near the start, the end, or in the credits
  if (direct || going) { soda.player.seek(e.pos); st.currentTime = e.pos; updateNowPlaying(); return e.pos; }
  resumeFloor = e.pos; // until the user answers (or seeks), playing from 0 must not overwrite this place
  showResume(e.pos);
}
// persist the resume position every ~5s of local playback, but only AFTER the resume offer has read
// the old position (else we'd clobber it with ~0s on reload), and never below an unanswered offer
function saveProgress(value, force) {
  if (!resumeReady || !currentKey || engine !== 'mpv' || !(st.duration > 0) || !(value > 1)) return;
  if (value < resumeFloor || (!force && Date.now() - lastSaveT <= 5000)) return;
  lastSaveT = Date.now();
  soda.history.save(currentKey, value, st.duration, currentTitle, force);
}
// The exact place, now. The 5 s throttle above lost up to 5 s at Stop, at a file switch and at quit
// (rc.19 hardware pass: stopped at 1:27, Continue Watching resumed at 1:22). Same guards, no throttle.
// Not once the file has ended: onEnded already removed it, and the clock still holds the last time-pos (≈ the
// duration), so the Stop, Up Next switch or quit after the end wrote it back as a finished entry. Those filled the
// recents(12) that Continue Watching reads before it drops near-end items, and pushed in-progress titles off the
// row after a folder binge. Replay clears st.ended, so a replayed file is saved again.
function flushProgress() {
  if (st.ended) return;
  if (engine === 'mpv') { saveProgress(st.currentTime, true); return; }
  if (!resumeReady || !currentKey || !(lastRemoteDur > 0) || !(lastRemotePos > 1)) return;
  lastSaveT = Date.now();
  soda.history.save(currentKey, lastRemotePos, lastRemoteDur, currentTitle, true);
}
let resumeOwner = null;
function showResume(pos) {
  resumeOwner = subtitleOwner();
  resumeTime.textContent = toPlayerTime(pos);
  resumeBtn.dataset.pos = pos;
  resumeBtn.classList.remove('hidden');
  clearTimeout(resumeTimer);
  resumeTimer = setTimeout(hideResume, 8000); // dismiss after a few seconds if ignored
}
function hideResume() { clearTimeout(resumeTimer); resumeOwner = null; resumeBtn.classList.add('hidden'); }
resumeBtn.addEventListener('click', () => { takeResumeOffer(); });
// The offer is taken: by its button, or by picking a TV while it shows. Returns the place the film went to, if it did.
function takeResumeOffer() {
  const p = parseFloat(resumeBtn.dataset.pos), ok = p > 0 && resumeOwner && ownsSubtitle(resumeOwner) && engine === 'mpv';
  if (ok) { soda.player.seek(p); st.currentTime = p; }
  hideResume();
  return ok ? p : undefined;
}

// ---- open / load / stop ----
// The TV waiting for the file about to open (an episode change there). Main keeps the old episode playing on it meanwhile.
function handOffTo() { return receiverAdvanceId && receiverAdvanceId !== STOPPED_ON_TV ? receiverAdvanceId : undefined; }
let reopen = null; // asks mpv for the film now open again, from its address: Replay, when mpv holds nothing
function replayFromStart() {
  if (mpvLive || !reopen) { showIcon('pause'); soda.player.seek(0); soda.player.play(); return; }
  // mpv lets go of a film at its end, and when the film goes to a TV, so there is nothing to seek in.
  resumeReady = false; filmOpening = true; pendingFresh = currentKey;
  showIcon('pause'); showSpinner(); reopen();
}
function open(src, opts) {
  reopen = () => open(src, opts);
  st.ended = false; showIcon('pause');
  home.classList.add('hidden'); player.classList.remove('hidden');
  showSpinner();
  replacingLive = mpvLive;
  soda.player.load(src, { referer: opts && opts.referer, forReceiver: handOffTo() }); // optional Referer for hotlink-protected web links
  soda.power.block();
}
async function openFileDialog() {
  const r = await soda.dialog.openFile({
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Video', extensions: ['mp4', 'mkv', 'webm', 'mov', 'avi', 'm4v', 'flv', 'ts', 'wmv', 'mpg', 'm3u', 'm3u8', 'pls'] },
      { name: 'Torrent', extensions: ['torrent'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });
  if (r && !r.canceled && r.filePaths && r.filePaths.length) {
    if (r.filePaths.length > 1) enqueue(r.filePaths); // multi-select → queue
    else routeSource(r.filePaths[0]);
  }
}
function stop() {
  flushProgress(); // before the receiver, the cast or mpv lets go of the place
  clearHandBack();
  closeUpNext(); releaseTvUpNext(); // a menu-bar Stop reaches no key or click handler: let a held TV go here
  clearTorrentNotice();
  clearErrorStop(); hideResume(); if (typeof toastOver === 'function') toastOver('tv-wait');
  if (engine === 'receiver') leaveReceiver(false);
  ++sourceIntent; ++folderIntent;
  replacingLive = false; // a Stop's own end-file still ends on Replay, as before
  filmOpening = false; tvRequest.end('stopped');
  if (engine === 'airplay') { soda.airplay.stop(); soda.airplay.hideButton(); setPlaybackEngine('mpv'); document.body.classList.remove('casting'); castOverlay.classList.add('hidden'); pickerShown = false; airPreparing = false; }
  if (engine === 'chromecast') { soda.cast.stop(); exitChromecast(); }
  if (engine === 'dlna') { soda.dlna.stop(); exitChromecast(); }
  soda.player.stop();
  soda.power.unblock();
  soda.media.clear(); // drop the Control Center Now Playing entry
  castDiscovering = false; // re-trigger discovery on the next load (cast.startDiscovery is idempotent)
  castAdvanceHost = null; receiverAdvanceId = null; dlnaAdvanceRef = null; airplayAdvance = false; tvAdvance = null; // returning home cancels any pending auto-next re-cast
  // reset UI back to the welcome screen
  st.loaded = st.ended = st.seeking = st.dragging = false;
  // Also reset paused. mpv emits `pause` only when it CHANGES, so a stale true here survives into
  // the next file and makes file-loaded below announce "not playing" — see the note there.
  st.paused = true;
  try { soda.player.playbackActive(false); } catch (e) {} // stopped → let a backgrounded renderer throttle
  st.duration = st.currentTime = st.vw = st.vh = 0;
  filmLength = nextHidden = null; refreshNext();
  seek.value = 0; seek.max = 100; seek.disabled = true; paint(seek, 0);
  curEl.textContent = '0:00'; totEl.textContent = '0:00';
  showIcon('pause'); hideSpinner();
  if (statsTimer) { clearInterval(statsTimer); statsTimer = null; statsPanel.classList.add('hidden'); } // was polling mediaStats() forever after Stop (Audit leak)
  btnAudio.classList.add('hidden'); btnSubs.classList.add('hidden');
  qualityEl.classList.add('hidden'); closeMenus();
  soda.torrent.cancel();
  torrentActive = false; applyRouteHints();
  torrentStatus.classList.add('hidden'); torrentModal.classList.add('hidden');
  btnPrev.classList.add('hidden'); btnNext.classList.add('hidden'); playerTitle.textContent = '';
  soda.window.setTitle('Spritz');
  player.classList.add('hidden'); home.classList.remove('hidden');
  renderContinueWatching();
}

// ---- bindings ----
playpause.addEventListener('click', () => {
  if (engine === 'receiver') { receiverControl(st.paused ? 'play' : 'pause'); return; }
  if (engine !== 'mpv') {
    const r = engine === 'airplay' ? soda.airplay : engine === 'chromecast' ? soda.cast : soda.dlna;
    // Ended on the TV (AirPlay keeps the route at the end) → replay there, like the Mac does. This branch used to
    // treat Replay as Pause, so it took a second press.
    if (!icReplay.classList.contains('hidden')) { st.ended = false; showIcon('pause'); remoteSeek(0); r.play(); soda.power.block(); }
    else if (!icPlay.classList.contains('hidden')) { r.play(); showIcon('pause'); }
    else { r.pause(); showIcon('play'); }
    return;
  }
  if (!st.loaded) return;
  if (!icReplay.classList.contains('hidden')) { // ended → replay
    st.ended = false; replayFromStart(); soda.power.block(); // showEnded let it go
    resumeFloor = 0; // from the start, on purpose: that answers the resume offer, as a seek does
  } else if (!icPlay.classList.contains('hidden')) {
    soda.player.play();
  } else {
    soda.player.pause();
  }
});
stopBtn.addEventListener('click', stop);
openBtn.addEventListener('click', openFileDialog);

// Mark a drag in progress so incoming time/status events don't yank the thumb back under
// the user's finger while scrubbing (matters most during casting — events arrive every 0.5s).
seek.addEventListener('mousedown', () => { st.dragging = true; });
seek.addEventListener('input', () => {
  st.dragging = true;
  const v = parseFloat(seek.value);
  const max = parseFloat(seek.max) || st.duration; // seek.max tracks the active engine's duration
  paint(seek, max ? v / max * 100 : 0);
  curEl.textContent = toPlayerTime(v);
});
seek.addEventListener('change', () => {
  st.dragging = false;
  const v = parseFloat(seek.value);
  if (engine !== 'mpv') { remoteSeek(v); return; }
  st.seeking = true; st.currentTime = v; resumeFloor = 0; // a deliberate seek answers the resume offer
  soda.player.seek(v); updateNowPlaying();
});

// ---- scrubber thumbnail preview (local files; on-demand ffmpeg frame) ----
const thumbPreview = $('#thumb-preview'), thumbImg = $('#thumb-img'), thumbTime = $('#thumb-time');
let thumbDebounce = null, thumbReq = 0;
seek.addEventListener('mousemove', (e) => {
  if (!st.loaded || !st.duration || engine !== 'mpv' || !currentLocalPath) return;
  const r = seek.getBoundingClientRect();
  const frac = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  const t = frac * st.duration;
  thumbImg.style.visibility = 'hidden';
  thumbTime.textContent = toPlayerTime(t);
  thumbPreview.style.left = e.clientX + 'px';
  thumbPreview.classList.remove('hidden');
  clearTimeout(thumbDebounce);
  const req = ++thumbReq, owner = subtitleOwner(), file = currentLocalPath;
  const ownsPreview = () => req === thumbReq && ownsSubtitle(owner) && engine === 'mpv' && file === currentLocalPath;
  thumbDebounce = setTimeout(async () => {
    if (!ownsPreview()) return;
    let url = null; try { url = await soda.thumbAt(file, t); } catch (e) {}
    if (url && ownsPreview()) {
      thumbImg.src = url; thumbImg.style.visibility = '';
    } // ignore out-of-order responses
  }, 130);
});
seek.addEventListener('mouseleave', () => { ++thumbReq; thumbPreview.classList.add('hidden'); clearTimeout(thumbDebounce); });
seek.addEventListener('mousedown', () => { st.dragging = true; });
document.addEventListener('mouseup', () => { st.dragging = false; });
seek.addEventListener('keydown', (e) => { if ([37, 38, 39, 40].includes(e.keyCode)) e.preventDefault(); });

volSlider.addEventListener('input', () => {
  if (engine === 'receiver') return;
  const frac = parseFloat(volSlider.value) / 100;
  st.volume = frac; st.muted = false;
  paint(volSlider, frac * 100);
  if (engine === 'airplay') soda.airplay.setVolume(frac);
  else if (engine === 'chromecast') soda.cast.setVolume(frac);
  else if (engine === 'dlna') soda.dlna.setVolume(frac);
  else { soda.player.setVolume(frac); soda.player.setMuted(false); }
  updateVolIcon();
});
volSlider.addEventListener('mousedown', () => volGroup.classList.add('active'));
document.addEventListener('mouseup', () => volGroup.classList.remove('active'));
muteBtn.addEventListener('click', () => {
  if (engine === 'receiver') return;
  st.muted = !st.muted;
  const restoreGain = !st.muted && st.volume === 0;
  if (restoreGain) { st.volume = 0.2; volSlider.value = 20; }
  if (engine !== 'mpv') {
    // Cast engines have no mute command — emulate via volume (0 ↔ last level) on the TV.
    const r = engine === 'airplay' ? soda.airplay : engine === 'chromecast' ? soda.cast : soda.dlna;
    r.setVolume(st.muted ? 0 : (st.volume || 0.2));
  } else {
    if (restoreGain) soda.player.setVolume(st.volume);
    soda.player.setMuted(st.muted);
  }
  updateVolIcon();
});
function updateVolIcon() {
  const off = st.muted || st.volume === 0;
  icVolOn.classList.toggle('hidden', off);
  icVolOff.classList.toggle('hidden', !off);
  paint(volSlider, off ? 0 : st.volume * 100);
}

fsBtn.addEventListener('click', () => soda.fullscreen.toggle());
player.addEventListener('dblclick', (e) => { if (!e.target.closest('.controls, .nextep')) soda.fullscreen.toggle(); });
soda.fullscreen.onChange((on) => {
  st.fs = on;
  icFsEnter.classList.toggle('hidden', on);
  icFsLeave.classList.toggle('hidden', !on);
  document.documentElement.classList.toggle('fullscreen', on);
  armIdle(); repositionPicker(); paintWindowButtons();
});

// ---- keybindings ----
function seekBy(d) {
  if (!st.loaded) return;
  // On a Google Cast, DLNA or AirPlay TV the step is from the TV's place: st.currentTime stays where the cast began.
  // Until the TV gets to a place it was sent to (by a key or the seek bar), the step is from that place.
  const onTv = engine === 'chromecast' || engine === 'dlna' || engine === 'airplay';
  const from = !onTv ? st.currentTime : tvAsked && Date.now() - tvAsked.when < 15000 ? tvAsked.at : lastRemoteAt || st.currentTime;
  const dur = onTv && lastRemoteDur || st.duration;
  const t = Math.max(0, Math.min(dur || (from + d), from + d));
  if (!onTv) { st.seeking = true; st.currentTime = t; }
  seek.value = t; paint(seek, dur ? t / dur * 100 : 0); curEl.textContent = toPlayerTime(t);
  remoteSeek(t);
}
// The dialogs are aria-modal: Tab and Shift-Tab wrap inside the open one, so the page behind it (window buttons,
// home screen) is not reachable by keyboard.
function modalFocusables(m) {
  return [...m.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')]
    .filter((el) => !el.disabled && el.getClientRects().length > 0);
}
function trapModalTab(e) {
  if (e.key !== 'Tab') return;
  const m = [...document.querySelectorAll('.modal[aria-modal="true"]')].find((d) => !d.classList.contains('hidden'));
  if (!m) return;
  const f = modalFocusables(m);
  if (!f.length) return;
  const i = f.indexOf(document.activeElement);
  if (i === -1 || (e.shiftKey ? i === 0 : i === f.length - 1)) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); }
}
document.addEventListener('keydown', trapModalTab, true);
document.addEventListener('keydown', (e) => {
  // Windows: Alt+Enter is full screen in most players there. It is not Next episode, nor Enter on the button with the focus.
  if (PLATFORM === 'win32' && e.keyCode === 13 && e.altKey && !e.ctrlKey) { e.preventDefault(); soda.fullscreen.toggle(); return; }
  // A focused button or role=button handles Space/Enter itself; the global shortcuts must not ALSO fire
  // (Space on a focused "Stop" would otherwise toggle play/pause and press Stop).
  if ((e.keyCode === 32 || e.keyCode === 13) && e.target.closest && e.target.closest('button, [role="button"]')) return;
  const tag = (e.target.tagName || '').toUpperCase();
  // Windows: a key pressed with Ctrl, Alt or the Windows key belongs to a menu or to Windows (Ctrl+M minimizes, Ctrl+.
  // stops, Alt+F4 closes, Win+M shows the desktop), so the single keys below leave it alone, as they leave a key typed
  // into a field. On the Mac those are on Command, which was never looked at here, and still is not.
  const typing = tag === 'TEXTAREA' || (tag === 'INPUT' &&
    !['range', 'button', 'checkbox', 'radio'].includes((e.target.type || '').toLowerCase())) ||
    (PLATFORM === 'win32' && (e.ctrlKey || e.altKey || e.metaKey));
  switch (e.keyCode) {
    case 32: if (typing || !st.loaded) return; e.preventDefault(); playpause.click(); break;        // Space
    case 37: if (typing || !st.loaded) return; e.preventDefault(); seekBy(-10); break;               // ←
    case 39: if (typing || !st.loaded) return; e.preventDefault(); seekBy(10); break;                // →
    case 38: if (typing || !st.loaded) return; e.preventDefault(); volSlider.value = Math.min(100, (+volSlider.value || 0) + 5); volSlider.dispatchEvent(new Event('input')); break; // ↑ volume +5%
    case 40: if (typing || !st.loaded) return; e.preventDefault(); volSlider.value = Math.max(0, (+volSlider.value || 0) - 5); volSlider.dispatchEvent(new Event('input')); break; // ↓ volume −5%
    case 13: if (!typing && nextTakesReturn()) { e.preventDefault(); pressNext(); } break;            // Return → Next episode, while its button is up
    case 77: if (!typing && st.loaded) muteBtn.click(); break;                                        // m → mute
    case 86: if (!typing && st.loaded && engine === 'mpv') soda.player.command('cycle', 'sub-visibility'); break; // v → subtitles on/off
    case 190: if (!typing && st.loaded && engine === 'mpv') soda.player.command('frame-step'); break; // . → step one frame forward
    case 27: if (!settingsModal.classList.contains('hidden')) closeSettings(); else if (!torrentModal.classList.contains('hidden')) torrentCancel.click(); else if ([menuAudio, menuSubs, menuCast, menuPlayback, menuPlaylist].some((m) => !m.classList.contains('hidden'))) closeMenus(); else if (st.fs) soda.fullscreen.toggle(); break; // Esc
    case 70: if (!typing && !e.metaKey && !e.ctrlKey) { e.preventDefault(); soda.fullscreen.toggle(); } break; // f → fullscreen (Cmd+F is Find; Ctrl+Cmd+F is the menu's)
    case 72: if (e.ctrlKey && engine === 'mpv') { const m = st.hwdec === 'no' ? (PLATFORM === 'win32' ? 'auto-safe' : 'auto-copy') : 'no'; soda.player.setHwdec(m); st.hwdec = m; } break; // Ctrl+H: off, or back to what the player starts with (the Windows one: auto-safe)
    case 68: if (e.ctrlKey) { debug.classList.toggle('hidden'); updateDebug(); } break;              // Ctrl+D
    case 221: if (!typing && st.loaded && engine === 'mpv') setSubDelay(st.subDelay + 0.1); break;   // ]
    case 219: if (!typing && st.loaded && engine === 'mpv') setSubDelay(st.subDelay - 0.1); break;   // [
    case 220: if (!typing && st.loaded && engine === 'mpv') setSubDelay(0); break;                   // \
    // PgUp / PgDn → next / previous chapter. mpv resolves 'add chapter ±1' itself, so this needs no
    // chapter list on our side; on media without chapters it is simply a no-op.
    case 33: if (!typing && st.loaded && engine === 'mpv') soda.player.command('add', 'chapter', 1); break;   // PgUp → next chapter
    case 34: if (!typing && st.loaded && engine === 'mpv') soda.player.command('add', 'chapter', -1); break;  // PgDn → previous chapter
    case 73: if (!typing) toggleStats(); break;                                                      // i → stats overlay
    case 48: case 49: case 50: case 51: // Ctrl+0/1/2/3 → Anime4K off / A / B / C (local engine only)
      if (e.ctrlKey && st.loaded && engine === 'mpv') setAnime4k(['', 'A', 'B', 'C'][e.keyCode - 48], true);
      break;
    case 188: if (PLATFORM === 'win32' ? e.ctrlKey && !e.altKey : e.metaKey) { e.preventDefault(); openSettings(); } else if (!typing && st.loaded && engine === 'mpv') soda.player.command('frame-back-step'); break; // Cmd+, (Ctrl+, on Windows) Settings / , step one frame back
  }
});

// ---- control-bar focus after mouse clicks ----
// A mouse click leaves focus on the clicked control-bar button, and the global shortcuts leave Space to a
// focused button (see below), so Space then pressed Stop or reopened a menu instead of pausing. A mouse
// click (detail > 0) gives focus back; Enter/Space on a button (detail 0) keeps it and its focus ring.
document.addEventListener('click', (e) => {
  const b = e.detail > 0 && e.target.closest ? e.target.closest('.controls button') : null;
  if (b) b.blur();
});

// ---- stats overlay (codecs / bitrate / fps / dropped frames) ----
const statsPanel = $('#stats-panel');
let statsTimer = null, statsRevision = 0, statsRequest = 0;
function toggleStats() {
  ++statsRevision;
  if (statsPanel.classList.contains('hidden')) {
    statsPanel.classList.remove('hidden'); refreshStats();
    statsTimer = setInterval(refreshStats, 1000);
  } else { statsPanel.classList.add('hidden'); clearInterval(statsTimer); statsTimer = null; }
}
async function refreshStats() {
  if (statsPanel.classList.contains('hidden')) return;
  const owner = subtitleOwner(), revision = statsRevision, request = ++statsRequest;
  let s = null; try { s = await soda.player.mediaStats(); } catch (e) {}
  if (statsPanel.classList.contains('hidden') || revision !== statsRevision || request !== statsRequest || !ownsSubtitle(owner)) return;
  if (!s || !s.vcodec) { statsPanel.textContent = 'no media'; return; }
  const kbps = (b) => b > 0 ? Math.round(b / 1000) + ' kb/s' : '—';
  statsPanel.textContent = [
    'Video  ' + (s.vcodec || '—'),
    '       ' + (s.width || 0) + '×' + (s.height || 0) + '  ' + (s.fps ? s.fps.toFixed(2) : '?') + ' fps  ' + kbps(s.vbitrate),
    '       hwdec: ' + (s.hwdec || 'no'),
    'Audio  ' + (s.acodec || '—') + '  ' + kbps(s.abitrate),
    'Drops  ' + (s.drops || 0) + ' vo / ' + (s.decoderDrops || 0) + ' dec',
    'Cache  ' + (s.cacheSecs ? s.cacheSecs.toFixed(1) + 's' : '—')
  ].join('\n');
}

// ---- drag-drop ----
window.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragging'); });
window.addEventListener('dragleave', (e) => { if (e.relatedTarget === null) document.body.classList.remove('dragging'); });
window.addEventListener('drop', (e) => {
  e.preventDefault(); document.body.classList.remove('dragging');
  const f = e.dataTransfer && e.dataTransfer.files[0];
  if (f) { const p = soda.pathForFile(f); if (p) routeSource(p); return; }
  const text = e.dataTransfer && e.dataTransfer.getData('text');
  if (text && isTorrentSrc(text)) routeSource(text);
});

// ---- controls auto-hide ----
let idleTimer = null;
function armIdle() {
  // Bound to mousemove, so this runs at pointer rate (60-120Hz while the mouse is moving) — which
  // is precisely when UI lag is felt. Only the timer needs re-arming that often; the class/cursor
  // writes and refreshAir() are only meaningful when actually LEAVING the idle state. contains()
  // is a cheap read and doesn't force layout. (Other call sites clear 'idle' directly, so the DOM
  // is the source of truth here rather than a flag that could desync from them.)
  if (controls.classList.contains('idle')) {
    controls.classList.remove('idle'); document.body.style.cursor = 'default';
    torrentStatus.classList.remove('controls-hidden'); // fade the peers/speed pill back in with the controls
    refreshAir();
  }
  clearTimeout(idleTimer);
  const owner = subtitleOwner();
  idleTimer = setTimeout(() => {
    if (!ownsSubtitle(owner)) return;
    if (!st.paused && st.loaded && engine === 'mpv') { // never auto-hide the cast remote
      controls.classList.add('idle'); document.body.style.cursor = 'none';
      torrentStatus.classList.add('controls-hidden'); // auto-hide the torrent pill alongside the controls
      refreshAir();
    }
  }, 2600);
}
document.addEventListener('mousemove', armIdle);

// The debug overlay used to show playback state only, which told you nothing when the interesting
// failures are all in the network subsystems. It now also reports what main is actually doing —
// LAN server address, what discovery has found, torrent health, and the recent errors that the
// catch-blocks swallow. This is the view that would have made a silent Local Network denial
// obvious in seconds instead of hours.
let diagTimer = null, diagBusy = false, diagRevision = 0;
const fmtAgo = (t) => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? s + 's' : Math.round(s / 60) + 'm'; };
async function updateDebug() {
  if (debug.classList.contains('hidden')) { ++diagRevision; if (diagTimer) { clearInterval(diagTimer); diagTimer = null; } return; }
  if (!diagTimer) diagTimer = setInterval(updateDebug, 1000); // refresh only while visible
  // One refresh in flight at a time. The 1s interval and the Ctrl+D keypress can both land here,
  // and two overlapping awaits can resolve out of order — painting older data over newer.
  if (diagBusy) return;
  diagBusy = true;
  const revision = diagRevision;
  // eslint-disable-next-line require-atomic-updates -- released by the single owner of the guard
  let d = null; try { d = await soda.diag(); } catch (e) {} finally { diagBusy = false; }
  if (revision !== diagRevision || debug.classList.contains('hidden')) return;
  const lines = [
    `pos ${toPlayerTime(st.currentTime)} / ${toPlayerTime(st.duration)}`,
    `${st.vw}x${st.vh}  hwdec=${st.hwdec}`,
    `paused=${st.paused} ended=${st.ended} seeking=${st.seeking}`
  ];
  if (d) {
    lines.push('');
    lines.push(`engine   ${d.engine || 'mpv'}`);
    if (d.runtime) {
      const r = d.runtime, versions = r.versions || {};
      lines.push(`runtime  ${r.kind || 'unknown'} ${r.platform || '?'} ${r.architecture || '?'}`);
      lines.push(`versions app=${r.appVersion || '?'} Electron=${versions.electron || 'none'} Node=${versions.node || '?'} ABI=${versions.modules || '?'}`);
      if (r.appPath) lines.push(`app      ${r.appPath}`);
      if (r.executable) lines.push(`binary   ${r.executable}`);
    }
    if (d.playbackOwner) {
      const owner = d.playbackOwner;
      lines.push(`owner    source=${owner.sourceGeneration} receiverIntent=${owner.receiverIntent}`);
      if (owner.pendingReceiver) lines.push(`pending  ${owner.pendingReceiver}`);
      if (owner.receiver) lines.push(`receiver ${owner.receiver.receiverId} epoch=${owner.receiver.epoch || 'direct'} autoplay=${owner.receiver.autoplay}`);
    }
    lines.push(`lan      ${d.lan && d.lan.address ? d.lan.address + (d.lan.port ? ':' + d.lan.port : '') : '(not serving)'}`);
    lines.push(`cast     ${d.cast.count} device(s)${d.cast.names.length ? ' — ' + d.cast.names.join(', ') : ''}`);
    lines.push(`dlna     ${d.dlna.count} renderer(s)${d.dlna.names.length ? ' — ' + d.dlna.names.join(', ') : ''}`);
    if (d.torrent) lines.push(`torrent  ${d.torrent.peers} peers, ${prettyBytes(d.torrent.speed || 0)}/s, ${Math.floor((d.torrent.progress || 0) * 100)}%`);
    if (d.engineLog && d.engineLog.length) {
      lines.push('');
      lines.push('engine changes:');
      d.engineLog.forEach((e) => lines.push(`  ${fmtAgo(e.t)} ago ${e.from} -> ${e.to}${e.reason ? ' (' + e.reason + ')' : ''}`));
    }
    if (d.errors && d.errors.length) {
      lines.push('');
      lines.push('recent errors:');
      d.errors.forEach((e) => lines.push(`  ${fmtAgo(e.t)} ago [${e.where}]${e.sourceGeneration != null ? ' source=' + e.sourceGeneration + ' intent=' + e.receiverIntent : ''} ${e.message}`));
    }
  }
  // Safe now that diagBusy makes this single-flight: only one refresh can reach this write.
  debug.textContent = lines.join('\n');
}

// ---- tracks / menus / quality ----
function trackLabel(t, kind) {
  const parts = [];
  if (t.lang) parts.push(String(t.lang).toUpperCase());
  if (t.title) parts.push(t.title);
  if (!parts.length) parts.push(kind + ' ' + t.id);
  return parts.join(' · ') + (t.external ? '  (ext)' : '');
}
// mpv's last track list for the current source. While casting to a Spritz Receiver the menus hold the
// TV's tracks instead, and mpv does not re-send its list when the cast ends — the file never changed —
// so leaving the TV replays this one. Tied to its source so a list can never cross into another film.
let localTrackList = null;
function restoreLocalTrackMenus() {
  if (localTrackList && localTrackList.intent === sourceIntent) onTrackList(localTrackList.tracks);
}
function onTrackList(tracks) {
  // mpv fires a transient empty track-list while swapping files; ignore it so the
  // menus don't flicker to empty mid-load (stop() resets menus explicitly).
  if (!Array.isArray(tracks) || tracks.length === 0) return;
  localTrackList = { intent: sourceIntent, tracks };
  const audio = tracks.filter((t) => t.type === 'audio');
  const subs = tracks.filter((t) => t.type === 'sub');

  audioList.innerHTML = '';
  audio.forEach((t) => {
    const li = document.createElement('li');
    li.dataset.track = t.id;
    li.textContent = trackLabel(t, 'Audio');
    li.classList.toggle('active', !!t.selected);
    // aid/sid set as STRINGS — mpv's track-id properties want "2"/"no", not a double.
    li.addEventListener('click', () => { soda.player.setProperty('aid', String(t.id)); recordLangPref('audio', t.lang); manualLangChoice.macAudio = true; closeMenus(); });
    audioList.appendChild(li);
  });
  btnAudio.classList.toggle('hidden', audio.length < 2);

  subList.querySelectorAll('li[data-track], li.cast-subsync').forEach((n) => n.remove());
  const offLi = subList.querySelector('li[data-sid="off"]');
  offLi.classList.toggle('active', !subs.some((t) => t.selected));
  offLi.onclick = () => { soda.player.setProperty('sid', 'no'); recordLangPref('sub', 'off'); closeMenus(); };
  subs.forEach((t) => {
    const li = document.createElement('li');
    li.dataset.track = t.id;
    li.textContent = trackLabel(t, 'Subtitle') + (t.selected && t.readyState === 1 ? ' — Loading' : t.selected && t.readyState === 3 ? ' — Unavailable' : '');
    li.classList.toggle('active', !!t.selected);
    li.addEventListener('click', () => { soda.player.setProperty('sid', String(t.id)); recordLangPref('sub', t.lang); closeMenus(); });
    subList.appendChild(li);
  });
  if (st.loaded) btnSubs.classList.remove('hidden');
  const picked = applyLangPref(audio, subs); // auto-pick the language this show was last watched in
  const wait = typeof advanceWaits !== 'undefined' && advanceWaits;
  if (wait) Promise.resolve(picked).then(() => { if (advanceWaits === wait) castAdvance(); });
}
// ---- per-show audio/subtitle language memory (A5) ----
// "Show" = the file's folder, so every episode in a season keeps the language you picked once.
// For an episode of a torrent season pack the pack is the show. A single-file torrent or a plain
// stream has no show to group by, so it keeps no memory.
function showKeyOf() {
  if (!currentLocalPath) { const ep = SpritzEpisodeKey.split(currentKey); return ep.fileIndex !== null ? ep.src : null; }
  const i = SpritzLocalPath.lastSeparator(currentLocalPath, PLATFORM);
  return i > 0 ? currentLocalPath.slice(0, i) : null;
}
let prefAppliedFor = null; // owned preference lookup and per-kind reconciliation
let manualLangChoice = { audio: false, sub: false };
// A new file is in mpv: its tracks get the show's saved language again and no pick on the last one counts.
// A pack's next episode keeps the source intent and the show key, so it calls this when mpv loads it.
function resetLangPrefForNewFile() { manualLangChoice = { audio: false, sub: false }; prefAppliedFor = null; }
function recordLangPref(kind, lang) {
  manualLangChoice[kind] = true;
  const key = showKeyOf(); if (!key) return;
  const v = (kind === 'sub' && lang === 'off') ? 'off' : (lang ? String(lang).toLowerCase() : null);
  if (v == null) return; // a track with no language tag carries no reusable preference
  soda.prefs.save(key, kind === 'audio' ? { audioLang: v } : { subLang: v });
}
// The Spritz Receiver and the show's subtitle language (2026-12-17): a subtitle chosen on the TV is saved like a choice
// in the Mac's own menu, and a film sent to the TV asks for the saved language. Before, neither happened, so the next
// episode on the TV always started with subtitles off.
function noteReceiverSubtitleChoice(lang) { if (typeof lang === 'string' && lang) recordLangPref('sub', lang); }
async function receiverSubLang() {
  const key = showKeyOf(); if (!key) return undefined;
  const pref = await Promise.resolve().then(() => soda.prefs.get(key)).catch(() => null);
  return pref && typeof pref.subLang === 'string' && pref.subLang ? pref.subLang : undefined;
}
// The same for the audio language (2026-12-23). Picked on the TV, or in this window's menu during the cast, it was
// never saved, and each next episode went to the TV on the track the Mac's player opens every file on.
// macAudio: this file's track was picked in the Mac's own player, and not on a TV since. That track goes to the TV as
// it is (main reads it from mpv), whatever the show's saved language; both resets above clear it.
// One language under its different codes: the TV's list comes from the server's probe, which can say 'fre' where mpv
// says 'fr' for the same track (as main/receiver-audio-plan.js langKey).
function audioLangKey(code) {
  const c = typeof code === 'string' ? code.trim().toLowerCase() : '';
  if (!c || c === 'und') return null;
  try { return new Intl.Locale(c).language || c; } catch (e) { return c; }
}
function noteReceiverAudioChoice(lang) { if (typeof lang === 'string' && lang) { recordLangPref('audio', lang); manualLangChoice.macAudio = false; } }
async function receiverAudioLang() {
  const key = showKeyOf(); if (!key || manualLangChoice.macAudio) return undefined;
  const pref = await Promise.resolve().then(() => soda.prefs.get(key)).catch(() => null);
  return pref && typeof pref.audioLang === 'string' && pref.audioLang ? pref.audioLang : undefined;
}
async function applyLangPref(audio, subs) {
  const key = showKeyOf(); if (!key) return;
  if (!prefAppliedFor || prefAppliedFor.intent !== sourceIntent || prefAppliedFor.target !== playbackTargetIntent || prefAppliedFor.key !== key) {
    prefAppliedFor = { key, intent: sourceIntent, target: playbackTargetIntent, audioDone: false, subDone: false, tuningDone: false,
      lookup: Promise.resolve().then(() => soda.prefs.get(key)).catch(() => null) };
  }
  const state = prefAppliedFor;
  state.audio = audio; state.subs = subs;
  const pref = await state.lookup;
  if (state !== prefAppliedFor || state.intent !== sourceIntent || state.target !== playbackTargetIntent || showKeyOf() !== key || engine !== 'mpv' || !pref) return;
  audio = state.audio; subs = state.subs;
  if (!state.audioDone && !manualLangChoice.audio && pref.audioLang) {
    const want = audioLangKey(pref.audioLang), m = audio.find((t) => (t.lang || '').toLowerCase() === pref.audioLang) || (want && audio.find((t) => audioLangKey(t.lang) === want));
    if (m) { state.audioDone = true; if (!m.selected) soda.player.setProperty('aid', String(m.id)); }
  }
  if (!state.subDone && !manualLangChoice.sub && pref.subLang) {
    if (pref.subLang === 'off' && subs.length) {
      state.subDone = true;
      if (subs.some((t) => t.selected)) soda.player.setProperty('sid', 'no');
    } else {
      const m = subs.find((t) => (t.lang || '').toLowerCase() === pref.subLang);
      if (m) { state.subDone = true; if (!m.selected) soda.player.setProperty('sid', String(m.id)); }
    }
  }
  if (state.tuningDone) return;
  state.tuningDone = true;
  // Restore the remembered tuning. Guarded per field so an older pref record (language only)
  // doesn't clobber the current session with zeros/defaults it never stored.
  if (typeof pref.subDelay === 'number' && pref.subDelay !== st.subDelay) setSubDelay(pref.subDelay);
  if (typeof pref.audioDelay === 'number' && pref.audioDelay !== st.audioDelay) setAudioDelay(pref.audioDelay);
  if (typeof pref.speed === 'number' && pref.speed > 0 && pref.speed !== playbackSpeed) { setSpeed(pref.speed); renderPlaybackMenu(); }
  if (typeof pref.zoom === 'number' && pref.zoom !== videoZoom) setZoom(pref.zoom);
}
// mpv emits aid/sid as "1"/"2"/"no" — move the active marker accordingly.
function setActiveTrack(list, idStr) {
  if (idStr === 'auto') return; // transient before mpv resolves to a concrete track id
  const want = (idStr === 'no' || idStr == null || idStr === false || idStr === '') ? 'off' : String(idStr);
  list.querySelectorAll('li').forEach((li) => {
    const key = (li.dataset.track != null) ? String(li.dataset.track)
      : (li.dataset.sid === 'off' ? 'off' : '');
    li.classList.toggle('active', key === want);
  });
}
function updateQuality() {
  if (st.vw && st.vh) {
    qualityEl.textContent = (st.vw >= 3820 || st.vh >= 2140) ? '4K'
      : (st.vw >= 1900 || st.vh >= 1060) ? '1080p'
      : (st.vw >= 1260 || st.vh >= 700) ? '720p' : (st.vh + 'p');
    qualityEl.classList.remove('hidden');
  } else qualityEl.classList.add('hidden');
}
function closeMenus() {
  [menuAudio, menuSubs, menuCast, menuPlayback, menuPlaylist].forEach((m) => m.classList.add('hidden'));
  document.querySelectorAll('[data-menu][aria-expanded]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  if (pickerShown) showPicker(false); // the native AirPlay picker only lives while the cast menu is open
}
[btnAudio, btnSubs, btnTune, btnPlaylist].forEach((btn) => btn.addEventListener('click', (e) => {
  e.stopPropagation();
  const target = document.getElementById(btn.dataset.menu);
  const willOpen = target.classList.contains('hidden');
  closeMenus();
  if (willOpen) {
    if (target === menuPlayback) renderPlaybackMenu();
    if (target === menuPlaylist) renderPlaylistMenu();
    target.classList.remove('hidden');
  }
  btn.setAttribute('aria-expanded', String(willOpen));
}));
document.addEventListener('click', (e) => {
  if (!e.target.closest('.menu') && !e.target.closest('[data-menu]')) closeMenus();
});
subAddBtn.addEventListener('click', async () => {
  const owner = subtitleOwner();
  closeMenus();
  const r = await soda.dialog.openFile({
    properties: ['openFile'],
    filters: [{ name: 'Subtitles', extensions: ['srt', 'ass', 'ssa', 'sub', 'smi', 'vtt'] }]
  });
  if (ownsSubtitle(owner) && r && !r.canceled && r.filePaths && r.filePaths[0]) soda.player.addSubtitleFile(r.filePaths[0]);
});
$('#sub-online').addEventListener('click', async () => {
  const owner = subtitleOwner();
  closeMenus();
  if (!currentLocalPath) { toast('Online subtitles need a local file', 3000); return; }
  toast('Searching OpenSubtitles…', 2500);
  const res = await soda.player.onlineSubtitles(currentLocalPath);
  if (!ownsSubtitle(owner)) return;
  if (res && res.ok) { soda.player.addSubtitleFile(res.srt); toast('Subtitles added: ' + (res.name || 'OpenSubtitles') + ' ✓', 3000); }
  else toast((res && res.error) || 'No subtitles found', 4000);
});
const clampDelay = (v) => Math.round(Math.max(-30, Math.min(30, v)) * 10) / 10;
const fmtDelay = (v) => (v > 0 ? '+' : '') + v.toFixed(1) + 's';
// Tuning that should survive re-opening the same title, alongside the language prefs. mpv resets
// delays per file, and re-dialling a 300ms subtitle offset (or the speed/zoom you always use for a
// given source) on every visit is exactly the kind of thing a player should remember for you.
function savePlaybackPref(partial) { const key = showKeyOf(); if (key) soda.prefs.save(key, partial); }
function setSubDelay(v) { st.subDelay = clampDelay(v); soda.player.setSubDelay(st.subDelay); $('#sub-delay-val').textContent = fmtDelay(st.subDelay); savePlaybackPref({ subDelay: st.subDelay }); }
function setAudioDelay(v) { st.audioDelay = clampDelay(v); soda.player.setProperty('audio-delay', st.audioDelay); $('#audio-delay-val').textContent = fmtDelay(st.audioDelay); savePlaybackPref({ audioDelay: st.audioDelay }); }
document.querySelectorAll('.delay-btn[data-delay]').forEach((b) => b.addEventListener('click', (e) => {
  e.stopPropagation();
  const step = parseFloat(b.dataset.step);
  if (b.dataset.delay === 'audio') setAudioDelay(st.audioDelay + step); else setSubDelay(st.subDelay + step);
}));

// ---- Open URL modal ----
const openUrlBtn = $('#open-url'), urlModal = $('#url-modal'), urlInput = $('#url-input'),
  urlReferer = $('#url-referer'), urlOpen = $('#url-open'), urlCancel = $('#url-cancel');
// A clipboard string worth auto-pasting: magnet/.torrent or any http(s) URL.
async function clipboardSource() {
  let t = ''; try { t = ((await soda.readClipboard()) || '').trim(); } catch (e) {}
  return (isTorrentSrc(t) || /^https?:\/\/\S+$/i.test(t)) ? t : null;
}
// `known` is a clipboard value the caller already read; otherwise it is read here. The modal opens
// at once and the paste lands when the read resolves, unless the person has started typing.
// It is also a click listener, so `known` may be an Event: only a string counts.
function showUrlModal(known) {
  if (typeof known !== 'string') known = '';
  closeMenus(); urlModal.classList.remove('hidden');
  urlInput.value = known;
  urlReferer.value = '';
  urlInput.focus(); urlInput.select();
  if (known) return;
  clipboardSource().then((c) => {
    if (!c || urlModal.classList.contains('hidden') || urlInput.value !== '') return;
    urlInput.value = c; urlInput.select(); // auto-paste a copied magnet/link
  });
}
// When the window regains focus on the home screen, a freshly-copied magnet pops the Open-URL
// box pre-filled — copy a link in the browser, switch to Spritz, hit Enter.
let lastClip = null;
window.addEventListener('focus', async () => {
  if (!home.classList.contains('hidden') && urlModal.classList.contains('hidden')) {
    const c = await clipboardSource();
    if (!home.classList.contains('hidden') && urlModal.classList.contains('hidden')
      && c && c !== lastClip && isTorrentSrc(c)) { lastClip = c; showUrlModal(c); }
  }
});
function hideUrlModal() { urlModal.classList.add('hidden'); }
function submitUrl() {
  const u = urlInput.value.trim(); if (!u) return;
  const referer = urlReferer.value.trim();
  hideUrlModal();
  routeSource(u, false, referer ? { referer } : undefined);
}
openUrlBtn.addEventListener('click', showUrlModal);
urlOpen.addEventListener('click', submitUrl);
urlCancel.addEventListener('click', hideUrlModal);
[urlInput, urlReferer].forEach((inp) => inp.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); submitUrl(); }
  else if (e.key === 'Escape') { e.preventDefault(); hideUrlModal(); }
  e.stopPropagation(); // don't let global Space/arrow handlers see modal typing
}));

// menu-driven actions from the app menu (main process)
if (soda.menu && soda.menu.onAction) {
  soda.menu.onAction((action) => {
    if (action === 'open-file') openFileDialog();
    else if (action === 'open-url') showUrlModal();
    else if (action === 'fullscreen') soda.fullscreen.toggle();
    else if (action === 'stop') stop();
    else if (action === 'playpause') playpause.click();
    else if (action === 'stats') toggleStats();
    else if (action === 'float') soda.window.toggleFloat();
    else if (action === 'mini') soda.window.toggleMini();
    else if (action === 'settings') openSettings();
    else if (action === 'shader-off') setAnime4k('', true);
    else if (action === 'shader-A') setAnime4k('A', true);
    else if (action === 'shader-B') setAnime4k('B', true);
    else if (action === 'shader-C') setAnime4k('C', true);
  });
}

// ---- torrent / magnet streaming ----
// True while a torrent stream is still downloading. Gates the peers/speed pill so it stays
// available (on hover, via armIdle's controls-hidden) during playback of a torrent, but never
// appears for a plain local file.
const torrentStatus = $('#torrent-status'), torrentModal = $('#torrent-modal'),
  torrentFileList = $('#torrent-file-list'), torrentCancel = $('#torrent-cancel');

function clearTorrentNotice() { $('#torrent-notice').classList.add('hidden'); }
function showTorrentNotice(message, error = false) {
  $('#torrent-notice-text').textContent = (error ? 'Torrent error: ' : '') + message;
  $('#torrent-notice').classList.toggle('error', error);
  $('#torrent-notice').classList.remove('hidden');
}
$('#torrent-notice-dismiss').addEventListener('click', clearTorrentNotice);

// route an opened source: torrents go through webtorrent, everything else to mpv
// ---- playback tune menu (speed / aspect / zoom) ----
let playbackSpeed = 1, videoZoom = 0;
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const ASPECTS = [['Default', '-1'], ['16:9', '16:9'], ['4:3', '4:3'], ['21:9', '64:27'], ['2.35:1', '2.35'], ['Stretch', '0']];
let currentAspect = '-1';
function setSpeed(v) { playbackSpeed = v; soda.player.setProperty('speed', v); savePlaybackPref({ speed: v }); }
function setAspect(v) { currentAspect = v; soda.player.setProperty('video-aspect-override', v); }
function setZoom(z) { videoZoom = Math.max(-0.5, Math.min(1, Math.round(z * 10) / 10)); soda.player.setProperty('video-zoom', videoZoom); const el = $('#zoom-val'); if (el) el.textContent = Math.round(videoZoom * 100) + '%'; savePlaybackPref({ zoom: videoZoom }); }
function renderPlaybackMenu() {
  const sl = $('#speed-list'); sl.innerHTML = '';
  SPEEDS.forEach((v) => {
    const li = document.createElement('li'); li.textContent = v === 1 ? 'Normal' : v + '×';
    li.classList.toggle('active', v === playbackSpeed);
    li.addEventListener('click', () => { setSpeed(v); renderPlaybackMenu(); });
    sl.appendChild(li);
  });
  const al = $('#aspect-list'); al.innerHTML = '';
  ASPECTS.forEach(([label, v]) => {
    const li = document.createElement('li'); li.textContent = label;
    li.classList.toggle('active', v === currentAspect);
    li.addEventListener('click', () => { setAspect(v); renderPlaybackMenu(); });
    al.appendChild(li);
  });
  $('#zoom-val').textContent = Math.round(videoZoom * 100) + '%';
}
menuPlayback.querySelectorAll('[data-zoom]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); setZoom(videoZoom + parseFloat(b.dataset.zoom)); }));

// ---- playlist menu (queue + repeat/shuffle) ----
function renderPlaylistMenu() {
  const list = $('#playlist-list'); list.innerHTML = '';
  // A multi-file torrent (episodes) takes over the playlist — clicking switches via selectFile.
  if (torrentQueue.length > 1) {
    torrentQueue.forEach((t, i) => {
      const li = document.createElement('li'); li.className = 'pl-item';
      const name = document.createElement('span'); name.textContent = t.name; name.className = 'pl-name';
      li.classList.toggle('active', i === torrentIdx);
      li.appendChild(name);
      li.addEventListener('click', () => { showSpinner(); selectTorrentFile(t.index); closeMenus(); });
      list.appendChild(li);
    });
    $('#pl-repeat').textContent = '↻ Repeat: ' + ({ off: 'Off', all: 'All', one: 'One' }[settings.repeat] || 'Off');
    $('#pl-shuffle').textContent = '🔀 Shuffle: ' + (settings.shuffle ? 'On' : 'Off');
    return;
  }
  if (!playQueue.length) { const li = document.createElement('li'); li.className = 'cast-empty'; li.textContent = 'Queue is empty'; list.appendChild(li); }
  playQueue.forEach((src, i) => {
    const li = document.createElement('li'); li.className = 'pl-item';
    const name = document.createElement('span'); name.textContent = titleFromSrc(src); name.className = 'pl-name'; name.title = name.textContent;
    li.classList.toggle('active', detachedQueueSource === null && i === qIndex);
    li.appendChild(name);
    const x = document.createElement('span'); x.textContent = '✕'; x.className = 'pl-remove'; x.title = 'Remove';
    x.addEventListener('click', (e) => { e.stopPropagation(); removeQueueItem(i); renderPlaylistMenu(); syncNavButtons(); });
    li.appendChild(x);
    li.addEventListener('click', () => { activateQueueItem(i); closeMenus(); });
    list.appendChild(li);
  });
  $('#pl-repeat').textContent = '↻ Repeat: ' + ({ off: 'Off', all: 'All', one: 'One' }[settings.repeat] || 'Off');
  $('#pl-shuffle').textContent = '🔀 Shuffle: ' + (settings.shuffle ? 'On' : 'Off');
}
$('#pl-repeat').addEventListener('click', (e) => { e.stopPropagation(); settings.repeat = { off: 'all', all: 'one', one: 'off' }[settings.repeat]; saveSettings(); renderPlaylistMenu(); refreshNext(); });
$('#pl-shuffle').addEventListener('click', (e) => { e.stopPropagation(); settings.shuffle = !settings.shuffle; saveSettings(); renderPlaylistMenu(); refreshNext(); });
$('#pl-add').addEventListener('click', async () => {
  const intent = sourceIntent, queue = playQueue;
  closeMenus();
  const r = await soda.dialog.openFile({ properties: ['openFile', 'multiSelections'], filters: [{ name: 'Media', extensions: ['mp4', 'mkv', 'webm', 'mov', 'avi', 'm4v', 'flv', 'ts', 'mp3', 'm4a', 'flac', 'wav'] }] });
  if (intent === sourceIntent && queue === playQueue && r && !r.canceled && r.filePaths && r.filePaths.length) { playQueue.push(...r.filePaths); syncNavButtons(); renderPlaylistMenu(); }
});

// queue helpers — a user open resets the queue; playNext walks it then auto-next-episode
const isPlaylistFile = (s) => /\.(m3u|pls)(\?|#|$)/i.test(String(s).split('?')[0]) && !/\.m3u8/i.test(s);
function removeQueueItem(index) {
  ++folderIntent;
  if (index < 0 || index >= playQueue.length) return;
  if (detachedQueueSource === null && index === qIndex) {
    detachedQueueSource = playQueue[index];
    qIndex = index - 1; // cursor preceding the next queued item; playback stays with the removed source
  } else if (index <= qIndex) qIndex--;
  playQueue.splice(index, 1);
}
function activateQueueItem(index) {
  detachedQueueSource = null;
  qIndex = index;
  routeSource(playQueue[index], true);
}
function enqueue(list, start = 0) { tvRequest.end('replaced'); castAdvanceHost = null; receiverAdvanceId = null; dlnaAdvanceRef = null; airplayAdvance = false; playQueue = list.slice(); detachedQueueSource = null; qIndex = start; if (playQueue[qIndex]) routeSource(playQueue[qIndex], true); }
// What would play next, without playing it: { title, from, go }, { loop, go } for repeat-one,
// 'folder' when only the folder can say, or null.
function nextTarget() {
  // Multi-file torrent: the next episode via selectFile (honoring repeat/shuffle).
  if (torrentQueue.length > 1 && torrentIdx >= 0) {
    if (settings.repeat === 'one') { const i = torrentQueue[torrentIdx].index; return { loop: true, go: () => selectTorrentFile(i) }; }
    const n = settings.shuffle ? Math.floor(Math.random() * torrentQueue.length)
      : (torrentIdx < torrentQueue.length - 1 ? torrentIdx + 1 : (settings.repeat === 'all' ? 0 : -1));
    if (n < 0) return null;
    const f = torrentQueue[n];
    return { title: f.name.replace(/\.[^.]+$/, ''), from: 'torrent', go: () => { showSpinner(); selectTorrentFile(f.index); } };
  }
  const item = (n) => ({ title: titleFromSrc(playQueue[n]), from: 'queue', go: () => activateQueueItem(n) });
  if (settings.repeat === 'one' && (detachedQueueSource !== null || qIndex >= 0)) { // loop current
    const s = detachedQueueSource !== null ? detachedQueueSource : playQueue[qIndex];
    return { loop: true, go: () => routeSource(s, true) };
  }
  if (settings.shuffle && playQueue.length > 1) { // random other item
    let n = -1; while (n < 0 || detachedQueueSource === null && n === qIndex) n = Math.floor(Math.random() * playQueue.length); return item(n);
  }
  if (qIndex < playQueue.length - 1) return item(qIndex + 1);
  if (settings.repeat === 'all' && (playQueue.length > 1 || detachedQueueSource !== null && playQueue.length > 0)) return item(0); // wrap to start
  if (currentLocalPath) return 'folder'; // no queue left → the next episode in the folder, if any
  return null;
}
function askFolderNext(found, none) {
  const intent = sourceIntent, request = ++folderIntent, source = currentLocalPath;
  const current = () => intent === sourceIntent && request === folderIntent && currentLocalPath === source;
  soda.fsSiblings(source).then((info) => { if (!current()) return; if (info && info.next) found(info.next); else none(); })
    .catch(() => { if (current()) none(); });
}
// The Next button (and other immediate advances): play what nextTarget names, now.
function playNext() {
  const t = nextTarget();
  if (t === 'folder') {
    askFolderNext((next) => routeSource(next, false, { autoNext: true }), () => { if (advancing) showEnded(); }); // a Next press mid-film just does nothing
    return true;
  }
  if (!t) return false;
  t.go(); return true;
}
function playPrev() {
  // Multi-file torrent: step back an episode (mirror playNext's torrent branch).
  if (torrentQueue.length > 1 && torrentIdx > 0) { showSpinner(); selectTorrentFile(torrentQueue[torrentIdx - 1].index); return; }
  if (detachedQueueSource !== null && qIndex >= 0) activateQueueItem(qIndex);
  else if (qIndex > 0) activateQueueItem(qIndex - 1);
}
// Prev/Next + playlist buttons appear together whenever there's a real queue or a multi-file torrent to
// walk (function declaration → safely callable from the toggle sites above it). Episode-skip was already
// wired to the OS media keys (playNext/playPrev); these just surface it in the control bar.
function syncNavButtons() {
  const show = playQueue.length >= 2 || detachedQueueSource !== null && playQueue.length > 0 || torrentQueue.length >= 2;
  btnPrev.classList.toggle('hidden', !show);
  btnNext.classList.toggle('hidden', !show);
  btnPlaylist.classList.toggle('hidden', !show);
  refreshNext(); // every change of film, queue or pack comes through here
}
btnPrev.addEventListener('click', () => playPrev());
btnNext.addEventListener('click', () => playNext());

// ---- Continue Watching wall (home screen, from watch history) ----
const continueWatching = $('#continue-watching'), cwRow = $('#cw-row');
let continueWatchingRevision = 0;
async function renderContinueWatching() {
  const revision = ++continueWatchingRevision;
  let items = []; try { items = await soda.history.recents(12); } catch (e) {}
  if (revision !== continueWatchingRevision) return;
  items = (items || []).slice(0, 12).filter((e) => e && !e.missing && e.pos > 5 && e.dur && e.pos < e.dur - 20); // in-progress files that still exist
  const seenPacks = new Set(); // one card per season pack: its most recent episode (recents is newest first)
  items = items.filter((e) => { const k = SpritzEpisodeKey.split(e.src); if (k.fileIndex === null) return true; if (seenPacks.has(k.src)) return false; seenPacks.add(k.src); return true; });
  if (!items.length) { continueWatching.classList.add('hidden'); return; }
  cwRow.innerHTML = '';
  let posterQueue = Promise.resolve();
  items.forEach((e) => {
    const card = document.createElement('div'); card.className = 'cw-card';
    const thumb = document.createElement('div'); thumb.className = 'cw-thumb';
    const glyph = document.createElement('div'); glyph.className = 'cw-glyph'; glyph.textContent = /^magnet:/i.test(e.src) ? '🧲' : /^https?:/i.test(e.src) ? '🌐' : '🎬';
    const prog = document.createElement('div'); prog.className = 'cw-prog';
    const bar = document.createElement('span'); bar.style.width = Math.min(100, Math.round(e.pos / e.dur * 100)) + '%';
    prog.appendChild(bar); thumb.appendChild(glyph); thumb.appendChild(prog);
    const name = document.createElement('div'); name.className = 'cw-name'; name.textContent = e.title || titleFromSrc(e.src);
    card.appendChild(thumb); card.appendChild(name);
    const ek = SpritzEpisodeKey.split(e.src), openOpts = ek.fileIndex !== null ? { resume: true, fileIndex: ek.fileIndex } : { resume: true };
    card.addEventListener('click', () => routeSource(ek.src, false, openOpts));
    // Operable without a pointer: focusable, announced as a button with the title and progress.
    card.setAttribute('role', 'button'); card.tabIndex = 0;
    card.setAttribute('aria-label', (e.title || titleFromSrc(e.src)) + ', ' + Math.min(100, Math.round(e.pos / e.dur * 100)) + '% watched. Resume');
    card.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); routeSource(ek.src, false, openOpts); } });
    cwRow.appendChild(card);
    // A slow entry's file check did not answer (stale network mount, sleeping disk); its poster request would stat
    // it synchronously on main and freeze the app, so it keeps the glyph.
    if (SpritzLocalPath.isLocalPath(e.src, PLATFORM) && !e.slow) posterQueue = posterQueue.then(async () => {
      if (revision !== continueWatchingRevision || !card.isConnected) return;
      const url = await soda.thumbAt(e.src, Math.max(1, e.pos), 'poster'); // poster = frame at resume point
      if (!url || revision !== continueWatchingRevision || !card.isConnected) return;
      const img = document.createElement('img'); img.src = url; thumb.replaceChild(img, glyph);
    }).catch(() => {});
  });
  continueWatching.classList.remove('hidden');
}

// ---- SponsorBlock ----
function youtubeId(u) {
  try {
    const url = new URL(u);
    if (/(^|\.)youtu\.be$/i.test(url.hostname)) return url.pathname.slice(1) || null;
    if (/(^|\.)youtube\.com$/i.test(url.hostname)) return url.searchParams.get('v');
  } catch (e) {}
  return null;
}
const SPONSOR_LABEL = { sponsor: 'sponsor', selfpromo: 'self-promo', interaction: 'reminder', intro: 'intro', outro: 'outro', music_offtopic: 'non-music' };
// A message, top centre over every screen. It never stops playback. The next message replaces it.
// It stays for `ms`, or longer when it takes longer to read. Whatever is opened or stopped meanwhile, it runs its time,
// unless it is `about` something that is over: toastOver('link') takes down the reason a link failed, and no other message.
// kind ('error' | 'warning' | 'info' | 'success') leads the text with a severity icon; plain toasts have none.
// A message that names the Mac is said in Windows' words there (platform-words.js).
const toastEl = $('#toast'), TOAST_MS_PER_LETTER = 60, TOAST_MAX_MS = 10000;
let toastTimer = null, toastAbout = null;
function toast(msg, ms, kind, about) {
  toastAbout = about || null; msg = SpritzPlatformWords.say(msg);
  const text = document.createElement('span'); text.className = 'toast-text'; text.textContent = msg;
  toastEl.replaceChildren(...(kind ? [toastIcon(kind)] : []), text);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.replaceChildren(), Math.min(TOAST_MAX_MS, Math.max(ms || 2200, String(msg).length * TOAST_MS_PER_LETTER)));
}
function toastOver(about) { if (toastAbout === about) toastEl.replaceChildren(); }
function toastIcon(kind) {
  const i = document.createElement('span');
  i.className = 'ci-slot toast-ic ' + kind;
  i.innerHTML = SpritzCastIcons.svg('toast-' + kind); // a constant from cast-icons.js, never message text
  return i;
}
// After Stop the home screen is up, and what a TV still says of the film (its stream closed, a change called off) is no news.
const filmIsOpen = () => home.classList.contains('hidden');
function showSponsorToast(cat) { toast('⏭ Skipped ' + (SPONSOR_LABEL[cat] || cat), 1600); }

// ---- Settings (persisted in localStorage; the single source of truth for video toggles) ----
const settingsModal = $('#settings-modal');
const settings = (() => {
  const def = { interpolation: false, anime4k: '', skipSponsors: true, subSize: 46, subBg: false, requireVpn: false, resumePrefetch: false, nextEpisodeAhead: false, continueOnTv: true, stillsOnTv: true, repeat: 'off', shuffle: false, stillWatching: true };
  try { return Object.assign(def, JSON.parse(localStorage.getItem('spritz-settings') || '{}')); } catch (e) { return def; }
})();
function saveSettings() { try { localStorage.setItem('spritz-settings', JSON.stringify(settings)); } catch (e) {} }
// Manual TV addresses. Discovery is best-effort by nature — multicast can be filtered, a TV's
// discovery service can be asleep, and macOS can deny local-network access without saying so. This
// is the escape hatch: probe these hosts directly, in addition to (never instead of) normal
// discovery, so a TV that never announces itself is still reachable.
function applyCastHosts() {
  const el = $('#set-cast-hosts'); if (!el) return;
  settings.castHosts = el.value || '';
  saveSettings();
  try { soda.cast.setManualHosts(settings.castHosts); } catch (e) {}
}
function setSubSize(px) {
  settings.subSize = parseInt(px, 10) || 46; $('#set-subsize').value = String(settings.subSize);
  soda.player.setProperty('sub-font-size', settings.subSize); saveSettings();
}
function setSubBg(on) {
  settings.subBg = !!on; $('#set-subbg').checked = !!on;
  // translucent box behind text vs. plain outlined text
  soda.player.setProperty('sub-back-color', on ? '#80000000' : '#00000000');
  soda.player.setProperty('sub-border-size', on ? 0 : 3);
  saveSettings();
}
function setStillWatching(on) { settings.stillWatching = !!on; $('#set-stillwatching').checked = !!on; saveSettings(); }
function setRequireVpn(on) { settings.requireVpn = !!on; $('#set-requirevpn').checked = !!on; saveSettings(); refreshVpnState(); pushPrefetchSetting(); }
// "You stopped here" prefetch lives in main (torrent.js); it needs the VPN rule too, since it starts a torrent unasked.
function pushPrefetchSetting() { try { soda.torrent.prefetchSetting(!!settings.resumePrefetch, !!settings.requireVpn, !!settings.nextEpisodeAhead); } catch (e) {} }
function setResumePrefetch(on) { settings.resumePrefetch = !!on; $('#set-prefetch').checked = !!on; saveSettings(); pushPrefetchSetting(); }
// "Continue watching" on the TV: main offers it, so main is told.
function pushContinueSetting() { try { soda.receiver.continueSetting(!!settings.continueOnTv); } catch (e) {} }
function setContinueOnTv(on) { settings.continueOnTv = !!on; $('#set-continuetv').checked = !!on; saveSettings(); pushContinueSetting(); }
// "With a picture of where you stopped" (the TV's home screen): main makes the pictures and tells the TV (carry-frame.js).
function pushStillsSetting() { try { soda.receiver.stillsSetting(!!settings.stillsOnTv); } catch (e) {} }
function setStillsOnTv(on) { settings.stillsOnTv = !!on; $('#set-stillstv').checked = !!on; saveSettings(); pushStillsSetting(); }
function setNextEpisodeAhead(on) { settings.nextEpisodeAhead = !!on; $('#set-nextahead').checked = !!on; saveSettings(); pushPrefetchSetting(); }
async function refreshVpnState() {
  let v = { active: false }; try { v = await soda.vpnStatus(); } catch (e) {}
  const el = $('#vpn-state'); if (el) el.textContent = v.active ? ('VPN: on (' + (v.name || '') + ')') : 'VPN: off';
}
function setInterpolation(on) { settings.interpolation = !!on; soda.player.setInterpolation(!!on); $('#set-interp').checked = !!on; saveSettings(); }
// say: main answers with what it did. Settings shows it itself, and at launch nobody asked.
function setAnime4k(mode, say) { settings.anime4k = mode || ''; soda.player.setShaders(mode || null, !!say); $('#set-anime4k').value = settings.anime4k; saveSettings(); }
function setSkipSponsors(on) {
  settings.skipSponsors = !!on; skipSponsors = !!on; $('#set-sponsors').checked = !!on; saveSettings();
  // Only if the same source is still playing when the reply lands (it can take 6 s): applied to whatever
  // was opened meanwhile, another video's segments would seek it past arbitrary stretches.
  if (on && !sponsorSegments.length && currentKey) { const key = currentKey, v = youtubeId(key); if (v) soda.sponsorSegments(v).then((s) => { if (currentKey === key) sponsorSegments = s || []; }); }
}
function applySettings() {
  setInterpolation(settings.interpolation); setAnime4k(settings.anime4k); setSkipSponsors(settings.skipSponsors);
  setSubSize(settings.subSize); setSubBg(settings.subBg);
  soda.player.setProperty('sub-codepage', 'auto'); // uchardet: auto-detect external-subtitle charset (no more mojibake)
  try { soda.cast.setManualHosts(settings.castHosts || ''); } catch (e) {} // manual TV addresses active from launch
}
// Windows: which program opens magnet links, and a button that gives them to Spritz. (On the Mac the app's own
// declaration does it and there is nothing to choose here.) `asked`: the answer to a press of the button.
function showMagnetState(s, asked) {
  const row = $('#row-magnet'), state = $('#magnet-state'), button = $('#set-magnet');
  if (!row || !state || !button) return;
  button.disabled = false;
  if (!s || !s.known) { state.textContent = 'Windows did not say which program opens magnet links.'; button.classList.remove('hidden'); return; }
  if (s.ours) { state.textContent = 'Spritz opens magnet links.'; button.classList.add('hidden'); return; }
  button.classList.remove('hidden');
  const who = s.handler ? s.handler + ' opens magnet links now.' : 'No program opens magnet links yet.';
  state.textContent = !asked ? who
    : s.settings ? who + ' Windows keeps to that choice until you change it: its Settings are open. Find MAGNET there (on Windows 10, under “Choose default apps by protocol”) and pick Spritz.'
      : who + ' Open Windows Settings, then Apps, then Default apps, find MAGNET and pick Spritz.';
}
function refreshMagnetState() {
  if (PLATFORM !== 'win32' || !soda.magnet) return;
  $('#row-magnet').classList.remove('hidden');
  soda.magnet.status().then((s) => showMagnetState(s, false), () => showMagnetState(null, false));
}
function claimMagnet() {
  if (PLATFORM !== 'win32' || !soda.magnet) return;
  $('#set-magnet').disabled = true;
  soda.magnet.claim().then((s) => showMagnetState(s, true), () => showMagnetState(null, true));
}

function openSettings() {
  $('#set-interp').checked = settings.interpolation; $('#set-anime4k').value = settings.anime4k; $('#set-sponsors').checked = settings.skipSponsors;
  $('#set-subsize').value = String(settings.subSize); $('#set-subbg').checked = settings.subBg; $('#set-requirevpn').checked = settings.requireVpn; $('#set-prefetch').checked = !!settings.resumePrefetch;
  $('#set-nextahead').checked = !!settings.nextEpisodeAhead;
  $('#set-continuetv').checked = !!settings.continueOnTv;
  $('#set-stillstv').checked = !!settings.stillsOnTv;
  $('#set-stillwatching').checked = settings.stillWatching !== false;
  $('#set-cast-hosts').value = settings.castHosts || '';
  refreshVpnState();
  refreshMagnetState();
  closeMenus(); // the AirPlay picker would lie on top of the dialog and take its clicks
  settingsReturn = document.activeElement;
  settingsModal.classList.remove('hidden');
}
let settingsReturn = null;
function closeSettings() {
  settingsModal.classList.add('hidden');
  const back = settingsReturn; settingsReturn = null;
  if (back && back.isConnected && back.focus) back.focus();
}
$('#set-cast-hosts').addEventListener('change', applyCastHosts);
window.addEventListener('beforeunload', () => { if (!settingsModal.classList.contains('hidden')) applyCastHosts(); }); // closed while still typing: no "change" comes
$('#set-interp').addEventListener('change', (e) => setInterpolation(e.target.checked));
$('#set-anime4k').addEventListener('change', (e) => setAnime4k(e.target.value));
$('#set-sponsors').addEventListener('change', (e) => setSkipSponsors(e.target.checked));
$('#set-subsize').addEventListener('change', (e) => setSubSize(e.target.value));
$('#set-subbg').addEventListener('change', (e) => setSubBg(e.target.checked));
$('#set-stillwatching').addEventListener('change', (e) => setStillWatching(e.target.checked));
$('#set-requirevpn').addEventListener('change', (e) => setRequireVpn(e.target.checked));
$('#set-magnet').addEventListener('click', claimMagnet);
// Back from Windows' Settings with the choice made: the row says so without the dialog being opened again.
window.addEventListener('focus', () => { if (!$('#settings-modal').classList.contains('hidden')) refreshMagnetState(); });
$('#set-prefetch').addEventListener('change', (e) => setResumePrefetch(e.target.checked));
$('#set-nextahead').addEventListener('change', (e) => setNextEpisodeAhead(e.target.checked));
$('#set-continuetv').addEventListener('change', (e) => setContinueOnTv(e.target.checked));
$('#set-stillstv').addEventListener('change', (e) => setStillsOnTv(e.target.checked));
pushPrefetchSetting(); pushContinueSetting(); pushStillsSetting(); // main starts with them off; tell it the saved choices
$('#settings-close').addEventListener('click', closeSettings);
settingsModal.addEventListener('click', (e) => { if (e.target === settingsModal) closeSettings(); });

// ---- Now Playing / media keys ----
function updateNowPlaying() {
  if (!st.loaded || engine !== 'mpv') return;
  soda.media.update({ title: currentTitle || 'Spritz', duration: st.duration || 0, elapsed: st.currentTime || 0, rate: st.paused ? 0 : 1 });
}
function remoteSeek(t) {
  if (engine === 'receiver') { receiverControl('seek', t); return; }
  if (engine !== 'mpv') tvAsked = { at: t, from: lastRemoteAt, when: Date.now() };
  if (engine === 'airplay') soda.airplay.seek(t);
  else if (engine === 'chromecast') soda.cast.seek(t);
  else if (engine === 'dlna') soda.dlna.seek(t);
  else { soda.player.seek(t); st.currentTime = t; resumeFloor = 0; updateNowPlaying(); } // a deliberate seek answers the resume offer
}
soda.media.onCommand(({ cmd, value }) => {
  noteInput(); // headphones and Control Center count as someone being there
  switch (cmd) {
    case 'play': if (st.paused) playpause.click(); break;
    case 'pause': if (!st.paused) playpause.click(); break;
    case 'toggle': playpause.click(); break;
    case 'next': playNext(); break;
    case 'prev': playPrev(); break;
    case 'forward': seekBy(10); break;
    case 'backward': seekBy(-10); break;
    case 'seek': if (typeof value === 'number') remoteSeek(value); break;
  }
});
function startTorrent(s) {
  st.ended = false; showIcon('pause');
  home.classList.add('hidden'); player.classList.remove('hidden');
  showSpinner(); soda.power.block();
  torrentActive = true; applyRouteHints();
  torrentStatus.classList.remove('hidden', 'controls-hidden'); torrentStatus.textContent = 'connecting…';
  soda.torrent.add(s);
}
function routeSource(src, fromQueue, opts) {
  flushProgress(); // the file being left keeps its exact place
  clearTorrentNotice(); toastOver('link'); // both say why the last one did not open
  if (engine === 'receiver') leaveReceiver(false);
  clearErrorStop();
  const intent = ++sourceIntent;
  ++folderIntent;
  const s = String(src).trim();
  // Leaving a torrent for a file or URL retires it here: only stop() did, so a magnet still connecting
  // kept running and its late events owned the new file — torrent:ready loaded over it, metadata popped
  // the episode picker on it, and a META/STALL timeout ran stop() and sent the user home.
  if (torrentActive && !isTorrentSrc(s)) {
    soda.torrent.cancel();
    torrentActive = false; applyRouteHints();
    torrentStatus.classList.add('hidden'); torrentModal.classList.add('hidden');
  }
  paintBuffered([]); // clear any stale torrent-buffered overlay from the previous source
  // Drop the previous file's decoded dimensions so the cast-routing 4K check (is4kSource) and the
  // quality badge don't read stale values when switching files WITHOUT a stop() (queue / next-episode
  // / Continue-Watching / drag-drop). They repopulate from the new file's dwidth/dheight. (Audit H6)
  st.vw = 0; st.vh = 0; updateQuality();
  manualLangChoice = { audio: false, sub: false };
  prefAppliedFor = null; // re-apply the show's saved language to this newly-loaded episode
  if (!fromQueue) { // user-initiated open
    if (isPlaylistFile(s)) { soda.parsePlaylist(s).then((items) => { if (intent === sourceIntent && items && items.length) enqueue(items.map((i) => i.url)); }).catch(() => {}); return; }
    playQueue = [s]; detachedQueueSource = null; qIndex = 0; advancing = false; // single-item queue
    // A manual open cancels any pending auto-next re-cast. The folder's next episode is not a manual open:
    // it must keep going on the TV that finished the last one (found on the LG over Spritz Receiver).
    if (!(opts && opts.autoNext)) { castAdvanceHost = null; receiverAdvanceId = null; dlnaAdvanceRef = null; airplayAdvance = false; tvAdvance = null; tvRequest.end('replaced'); }
  }
  // Any non-torrent source clears the torrent playlist (a new torrent repopulates via onMetadata). This used to
  // run for user opens only, so a queue opened after a pack episode (multi-select, .m3u) kept the old episodes:
  // nextTarget/playPrev took the torrent branch, selectFile went to the torrent cancelled above, and the spinner
  // never stopped while the queue never moved on.
  if (!isTorrentSrc(s)) { torrentQueue = []; torrentIdx = -1; }
  currentLocalPath = SpritzLocalPath.isLocalPath(s, PLATFORM) ? s : null; // folder auto-next only for local files
  currentKey = s; currentTitle = titleFromSrc(s); lastSaveT = 0; resumeReady = false; filmOpening = true; resumeFloor = 0; lastRemotePos = lastRemoteDur = 0; // key resume/history by original source
  // A Continue Watching card resumes without asking; for an episode of a pack, that episode's own key.
  const cardFile = opts && Number.isInteger(opts.fileIndex) ? opts.fileIndex : null;
  pendingResume = opts && opts.resume ? (cardFile !== null ? SpritzEpisodeKey.make(s, cardFile) : s) : null;
  pendingFresh = opts && opts.fresh ? (cardFile !== null ? SpritzEpisodeKey.make(s, cardFile) : s) : null;
  torrentBase = isTorrentSrc(s) ? s : null; pendingTorrentFile = torrentBase ? cardFile : null;
  playerTitle.textContent = currentTitle; // show the title in the control bar (centered; hidden bar = hidden title)
  hideResume();
  syncNavButtons(); // prev/next/playlist visibility — show for a real queue OR a multi-file torrent
  sponsorSegments = []; const vid = youtubeId(s); // SponsorBlock: fetch skip segments for YouTube
  if (vid && skipSponsors) soda.sponsorSegments(vid).then((segs) => { if (currentKey === s) sponsorSegments = segs || []; });
  if (isTorrentSrc(s)) {
    // VPN kill-switch: when enabled, refuse to start a torrent unless a tunnel is up.
    if (settings.requireVpn) {
      soda.vpnStatus().then((v) => {
        if (intent !== sourceIntent) return;
        if (v && v.active) startTorrent(s);
        else { filmOpening = false; tvRequest.end('vpn'); toast('Torrent blocked — no VPN active (kill-switch is on in Settings)', 5000); }
      });
      return;
    }
    startTorrent(s);
  } else if (/^https?:\/\//i.test(s) && !isDirectMedia(s)) {
    // stream-site page (YouTube/Vimeo/…) → main resolves via yt-dlp, then plays
    st.ended = false; showIcon('pause');
    home.classList.add('hidden'); player.classList.remove('hidden');
    showSpinner(); soda.power.block();
    replacingLive = mpvLive;
    reopen = () => soda.player.openSite(s, { forReceiver: handOffTo() });
    reopen();
  } else {
    open(s, opts); // local file or direct media URL (opts.referer for protected web links)
  }
}
soda.player.onNotice(({ message }) => {
  console.warn('[notice]', message);
  toast(message, 6000, 'error', 'link'); // still there on the home screen, where scheduleErrorStop goes
  if (filmOpening) tvRequest.end('open');
  scheduleErrorStop(2400);
});

// Torrent episode order (natural). Built once: localeCompare with options builds a fresh ICU collator per
// comparison, ~10k of them when a 1,000-episode pack's metadata arrives.
soda.torrent.onMetadata((m) => {
  if (!torrentActive) return; // a retired torrent's metadata must not open the picker over the next source
  const playable = (m.files || []).filter((f) => f.playable)
    .sort(SpritzPackOrder.compare); // by folder, then name: a pack with a folder per season
  // Remember all episodes as a torrent playlist so the user can switch/auto-advance between them.
  torrentQueue = playable.map((f) => ({ index: f.index, name: f.name }));
  torrentIdx = -1;
  const wanted = pendingTorrentFile; pendingTorrentFile = null;
  if (playable.length > 1 && wanted !== null && playable.some((f) => f.index === wanted)) { showSpinner(); selectTorrentFile(wanted); return; } // a card: straight to its episode
  if (playable.length > 1) {
    torrentFileList.innerHTML = '';
    playable.forEach((f) => {
      const li = document.createElement('li');
      const b = document.createElement('button'); b.type = 'button'; b.className = 'tf'; b.title = f.name; // a button: Tab and Return work
      const name = document.createElement('span'); name.className = 'tf-name'; name.textContent = f.name.replace(/[._ -]/g, '$&\u200b'); // may break after a dot
      const size = document.createElement('span'); size.className = 'tf-size'; size.textContent = prettyBytes(f.length);
      b.appendChild(name); b.appendChild(size); li.appendChild(b);
      li.dataset.index = f.index;
      li.addEventListener('click', () => { torrentModal.classList.add('hidden'); showSpinner(); selectTorrentFile(+li.dataset.index); });
      torrentFileList.appendChild(li);
    });
    closeMenus(); torrentModal.classList.remove('hidden');
  }
  // single playable file → main auto-plays
});
// Select a file within the active torrent and track our position for the playlist + auto-advance.
function selectTorrentFile(index) {
  // The episode being left keeps its exact place, as routeSource() does: a pack switch never goes through
  // routeSource(), so picking the next episode kept only the last 5 s-throttled save of this one. Not after a
  // finish (Up Next, repeat-one, Replay showing): onEnded already removed that entry, and this would write it back.
  if (!advancing && !st.ended) flushProgress();
  if (engine === 'receiver') leaveReceiver(false); // as routeSource() does: the TV's stream is about to go (LG 2026-12-22)
  clearTorrentNotice();
  soda.power.block(); // as open() does: an episode picked from Replay comes after showEnded let the lock go
  torrentIdx = torrentQueue.findIndex((t) => t.index === index);
  syncNavButtons();
  // In a pack each episode is its own entry: own key, title and resume point. The pack-wide entry that
  // older versions saved meant nothing (it applied one time to any episode), so it goes on first use.
  if (torrentQueue.length > 1 && torrentBase) {
    if (currentKey === torrentBase) soda.history.remove(torrentBase);
    const t = torrentQueue[torrentIdx];
    currentKey = SpritzEpisodeKey.make(torrentBase, index);
    if (t) currentTitle = t.name.replace(/\.[^.]+$/, '');
    playerTitle.textContent = currentTitle;
    lastSaveT = 0; resumeReady = false; filmOpening = true; resumeFloor = 0; hideResume(); // read this episode's own place first
  }
  const after = settings.shuffle || settings.repeat === 'one' ? null : torrentQueue[torrentIdx + 1];
  soda.torrent.selectFile(index, after ? after.index : null); // the one after it: its opening is fetched early
}
const seekBuffered = $('#seek-buffered');
// Paint the downloaded byte-ranges of the torrent file onto the scrubber so you can see what's
// safe to seek to. ranges = [[startFrac,endFrac],…] of the file (≈ of the timeline).
function paintBuffered(ranges) {
  if (!seekBuffered) return;
  seekBuffered.innerHTML = (ranges || []).map(([a, b]) =>
    `<span class="seg" style="left:${(a * 100).toFixed(2)}%;width:${Math.max(0, (b - a) * 100).toFixed(2)}%"></span>`).join('');
}
// While a torrent plays on the Spritz TV app, tell it how the download is going (at most every 2 s), so a TV that
// runs out of film can say why instead of only spinning (2026-12-15, mockup next/tv-next.html `waitdata`).
let lastDownloadSentAt = 0;
function forwardDownload(p, now) {
  if (engine !== 'receiver' || !activeReceiver || !p || now - lastDownloadSentAt < 2000) return;
  lastDownloadSentAt = now;
  const sources = Number.isInteger(p.senders) ? p.senders : (Number.isInteger(p.peers) ? p.peers : 0);
  soda.receiver.command(activeReceiver.id, 'download', { rate: Math.max(0, Math.round(Number(p.speed) || 0)), sources,
    ...(typeof activeReceiver.mediaId === 'string' ? { mediaId: activeReceiver.mediaId } : {}) }).catch(() => {});
}
soda.torrent.onProgress((p) => {
  if (!torrentActive) return; // a queued tick must not resurrect a failed/stopped stream
  forwardDownload(p, Date.now());
  paintBuffered(p.buffered);
  const model = SpritzTorrentStatus.model(p, { loaded: st.loaded, paused: st.paused, prettyBytes });
  if (model.complete) { torrentStatus.classList.add('hidden'); return; }
  torrentStatus.classList.remove('hidden');
  // stay in step with the control bar: a tick must not bring the pill back over a clean picture.
  // While casting the bar is a remote that never auto-hides, so the pill always shows.
  if (engine === 'mpv' && controls.classList.contains('idle')) torrentStatus.classList.add('controls-hidden');
  else torrentStatus.classList.remove('controls-hidden');
  const dot = document.createElement('span'); dot.className = 'dot ' + model.dot;
  torrentStatus.replaceChildren(dot, document.createTextNode(model.text));
  torrentStatus.title = 'Torrent stream: ' + model.text;
});
// A pack's episode switch reaches mpv here, not through routeSource(): reset the language guards now, when
// the next track list is this episode's, not at selectTorrentFile() while the last one still plays.
soda.torrent.onReady(({ url }) => { if (torrentActive) { replacingLive = mpvLive; resetLangPrefForNewFile(); reopen = () => soda.player.load(url, { forReceiver: handOffTo() }); reopen(); } }); // an episode switch replaces a live file
soda.torrent.onWarning(({ message }) => { if (torrentActive) showTorrentNotice(message); });
function torrentFailed({ message }) {
  if (!torrentActive) return;
  console.error('[torrent]', message);
  tvRequest.end('download'); // before stop(), which would call it a Stop
  stop();
  showTorrentNotice(message, true); // home-screen explanation survives progress ticks until dismissed
}
soda.torrent.onError(torrentFailed);
torrentCancel.addEventListener('click', () => { torrentModal.classList.add('hidden'); stop(); });

// ---- Cast / AirPlay — ONE button, unified menu (AirPlay + Chromecast + DLNA) ----
// AirPlay can't be opened programmatically (you must click the native AVRoutePickerView), so the
// picker is overlaid on the "AirPlay" row of the cast menu and shown only while that menu is open.
$('#cast-airplay-detail').textContent = SpritzRouteHints.routeDetail('airplay');
$('#cast-airplay-row').title = SpritzRouteHints.routeTooltip('airplay');
const airRow = $('#cast-airplay-row'), castOverlay = $('#casting-overlay'), castStop = $('#cast-stop');
// The native icon remains in its left strip; the label and keyboard use the same native control.
airRow.addEventListener('click', (e) => { e.stopPropagation(); revealAirRow(); soda.airplay.openPicker(); });
airRow.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault(); e.stopPropagation(); revealAirRow(); soda.airplay.openPicker();
});
// The native picker centres its glyph in the rectangle it is given, so give it the 28px icon column every cast row
// has (10px in from the row's edge), and its glyph sits where the other rows' icons do.
const PICKER_STRIP = 28, PICKER_INSET = 10;
function airRect() { const r = airRow.getBoundingClientRect(); return { x: r.left + PICKER_INSET, y: r.top, w: Math.min(r.width, PICKER_STRIP), h: r.height }; }
// The picker is a native view laid over the AirPlay row, and it is not clipped by the menu. When the menu scrolls
// (it is height-capped) the row can leave the visible part, and the picker must go with it, not hover over
// whatever scrolled underneath.
function airRowVisible() {
  const r = airRow.getBoundingClientRect();
  if (!r.width) return false;
  const m = document.getElementById('menu-cast').getBoundingClientRect();
  return r.top >= m.top - 1 && r.bottom <= m.bottom + 1;
}
// The row can move with nothing to announce it: a TV that comes online changes places with it and the menu keeps its
// size. So while the menu is open the picker follows the row on every frame, and main hears only of a change.
let pickerAt = '';
function placePicker() {
  if (!pickerShown) return;
  const at = airRowVisible() ? Object.values(airRect()).join() : 'away';
  if (at === pickerAt) return;
  pickerAt = at;
  airRow.classList.toggle('native-glyph', airRowVisible()); // the system glyph is drawn in our icon column: hide ours
  if (airRowVisible()) soda.airplay.showButton(airRect()); else soda.airplay.hideButton();
}
function followPicker() {
  if (!pickerShown || document.getElementById('menu-cast').classList.contains('hidden')) return;
  placePicker(); requestAnimationFrame(followPicker);
}
function showPicker(show) {
  if (PLATFORM === 'win32') return; // no AirPlay there: its row is hidden, and no native picker is ever placed or asked for
  pickerShown = show; pickerAt = '';
  if (show) requestAnimationFrame(followPicker); else { airRow.classList.remove('native-glyph'); soda.airplay.hideButton(); }
}
// macOS opens nothing from a picker that is hidden, and it is hidden while its row is partly cut off.
function revealAirRow() { if (!airRowVisible()) { airRow.scrollIntoView({ block: 'nearest' }); placePicker(); } }
function refreshAir() { refreshCast(); } // the single button + picker are driven by refreshCast/the menu
function repositionPicker() { placePicker(); }
// The overlay's glyph names the route in use ('airplay' | 'cast' | 'dlna' | 'receiver'); its badge breathes until
// the TV is playing (castReached). Finished and error swap the badge, on the same frame.
function setCastRoute(route) {
  castOverlay.dataset.route = route; castOverlay.classList.remove('finished', 'error'); castOverlay.classList.add('connecting');
}
function castReached() {
  castOverlay.classList.remove('connecting', 'error');
}
function setCastOverlayState(state) { // 'playing' | 'finished' | 'error'
  castOverlay.classList.remove('connecting', 'finished', 'error');
  if (state === 'finished' || state === 'error') castOverlay.classList.add(state);
}
// What the window says while a film is on its way to a Spritz TV (test/tv-getting-ready-words.test.js).
// Being prepared: the reason nothing has happened on the TV yet. No spinner: the film plays on here until the TV has it.
function tvGettingReady(r, on) {
  if (on) toast('Getting ' + (r.name || 'the TV') + ' ready…', 60000, 'info', 'tv-ready');
  else toastOver('tv-ready');
}
// Sent, and now this TV says it has the film: no longer "Starting on".
function tvHasTheFilm(target) { castOverlay.querySelector('.cast-text').textContent = 'Playing on ' + (target.name || 'TV'); }
// The TV has dropped off the network, or is back. The Mac waits two minutes for it (the film may well be playing on
// there), and used to go on saying "Playing on" the whole time, with only a seek bar that no longer worked to tell.
function tvInTouch(inTouch) {
  const was = !activeReceiver.outOfTouch;
  activeReceiver.outOfTouch = !inTouch;
  const name = activeReceiver.name || 'TV', text = castOverlay.querySelector('.cast-text');
  // Out of touch: said again each time, because the shared clock update takes the breathing off whenever the place is
  // past zero (updateRemoteTime), and what this TV last said is old news.
  if (!inTouch) { text.textContent = name + ' isn\u2019t answering \u00b7 waiting'; castOverlay.classList.add('connecting'); return; }
  // Back. Whether it still has the film is read from what it says next (syncReceiverPlayback goes on from here).
  if (!was) text.textContent = activeReceiver.confirmed ? 'Playing on ' + name : 'Starting on ' + name + '\u2026';
}
// The overlay's Stop control: a stop square for AirPlay and Cast/DLNA; a laptop with an arrow home for Spritz
// Receiver's Return to Mac, which is not destructive and so does not turn red on hover.
const castStopIc = $('#cast-stop-ic'), castStopLabel = $('#cast-stop-label');
function setStopControl(route) {
  const ret = route === 'receiver';
  castStopLabel.textContent = ret ? SpritzPlatformWords.say('Return to Mac') : route === 'airplay' ? 'Stop AirPlay' : 'Stop Casting';
  castStopIc.innerHTML = SpritzCastIcons.svg(ret ? 'return-mac' : 'stop');
  castStop.classList.toggle('return', ret);
}
function enterCasting() {
  leaveReceiverForCast();
  castStarted();
  setPlaybackEngine('airplay'); document.body.classList.add('casting'); setCastRoute('airplay');
  castOverlay.querySelector('.cast-text').textContent = airPreparing ? 'Getting the TV ready…' : 'Playing on AirPlay';
  setStopControl('airplay');
  castOverlay.classList.remove('hidden'); hideSpinner();
  // Hide the DOM menus, but do NOT hide the native AVRoutePickerView — hiding it mid-handshake (a
  // 4K webOS AirPlay-2 session takes several seconds to negotiate) tears the route down → idle TV
  // with no video. Park it OFF-SCREEN instead (visible, route context alive); fully dropped on exit.
  [menuAudio, menuSubs, menuCast, menuPlayback, menuPlaylist].forEach((m) => m.classList.add('hidden'));
  pickerShown = true; soda.airplay.showButton({ x: -9999, y: -9999, w: 1, h: 1 });
  refreshCast(); // the Cast button stays, showing the route
  showIcon('pause'); st.paused = false; seek.disabled = false;
  controls.classList.remove('idle'); document.body.style.cursor = 'default';
  btnAudio.classList.add('hidden'); btnSubs.classList.add('hidden'); // until AVPlayer reports tracks
  // HLS audio/subtitle selection groups load AFTER the route engages and routinely arrive past 5s
  // for a downloading torrent. Kick a self-rescheduling poll (capped 30s) instead of a fixed ladder
  // that gives up forever — also re-triggered by the addon's 'status' (ready-to-play) event.
  airTracksStart = Date.now();
  populateAirTracks();
}
let airPollTimer = null, airTracksStart = 0;
// Build the audio/subtitle menus from the casting AVPlayer's media selection groups,
// wired to soda.airplay.select* instead of mpv's aid/sid.
let airTrackRequest = 0;
async function populateAirTracks() {
  if (engine !== 'airplay') return;
  const owner = subtitleOwner(), request = ++airTrackRequest;
  let t = null; try { t = await soda.airplay.mediaTracks(); } catch (e) {}
  if (engine !== 'airplay' || !ownsSubtitle(owner) || request !== airTrackRequest) return;
  const ownsMenu = () => engine === 'airplay' && ownsSubtitle(owner) && request === airTrackRequest;
  const refreshOwned = () => { if (ownsMenu()) populateAirTracks(); };
  const audio = (t && t.audio) || [], subs = (t && t.subs) || [];
  audioList.innerHTML = '';
  audio.forEach((o, i) => {
    const li = document.createElement('li');
    li.textContent = o.name || ('Audio ' + (i + 1));
    li.classList.toggle('active', !!o.selected);
    li.addEventListener('click', () => { if (!ownsMenu()) return; soda.airplay.selectAudio(i); closeMenus(); setTimeout(refreshOwned, 350); });
    audioList.appendChild(li);
  });
  btnAudio.classList.toggle('hidden', audio.length < 2);
  subList.querySelectorAll('li[data-track], li.cast-subsync').forEach((n) => n.remove());
  const offLi = subList.querySelector('li[data-sid="off"]');
  offLi.classList.toggle('active', !subs.some((o) => o.selected));
  offLi.onclick = () => { if (!ownsMenu()) return; soda.airplay.selectSubtitle(-1); closeMenus(); setTimeout(refreshOwned, 350); };
  subs.forEach((o, i) => {
    const li = document.createElement('li');
    li.dataset.track = i;
    li.textContent = o.name || ('Subtitle ' + (i + 1));
    li.classList.toggle('active', !!o.selected);
    li.addEventListener('click', () => { if (!ownsMenu()) return; soda.airplay.selectSubtitle(i); closeMenus(); setTimeout(refreshOwned, 350); });
    subList.appendChild(li);
  });
  btnSubs.classList.toggle('hidden', subs.length === 0);
  // Keep polling while the groups still haven't arrived (≤30s) — they load asynchronously.
  if (engine === 'airplay' && btnAudio.classList.contains('hidden') && btnSubs.classList.contains('hidden')
      && Date.now() - airTracksStart < 30000) {
    clearTimeout(airPollTimer); airPollTimer = setTimeout(refreshOwned, 1000);
  }
}
function exitCasting() {
  airPreparing = false;
  if (engine !== 'airplay') return;
  setPlaybackEngine('mpv'); document.body.classList.remove('casting'); castOverlay.classList.add('hidden');
  pickerShown = false; soda.airplay.hideButton(); // fully drop the parked picker now the cast ended
  refreshAir();
}
function updateRemoteTime(cur, dur) {
  noteRemoteTime(cur);
  if (cur > 0) lastRemotePos = cur;
  if (dur > 0) lastRemoteDur = dur;
  if (cur > 0 && !airPreparing) castReached(); // the TV's clock moves: it is playing
  if (dur > 0) { seek.max = dur; totEl.textContent = toPlayerTime(dur); }
  if (!st.dragging) { seek.value = cur; paint(seek, dur ? cur / dur * 100 : 0); curEl.textContent = toPlayerTime(cur); }
  paintNext();
  // Persist resume position during a cast too (was mpv-only) — otherwise time spent watching on a TV
  // never reaches Continue-Watching. Same throttle/guards as local playback. (Audit M6)
  if (resumeReady && currentKey && engine !== 'mpv' && dur > 0 && cur > 1 && Date.now() - lastSaveT > 5000) {
    lastSaveT = Date.now(); resumeFloor = 0; // this writes over the place an unanswered offer was holding: nothing is left to hold back for
    soda.history.save(currentKey, cur, dur, currentTitle);
  }
}
let advanceWaits = null; // the next film is on its way to the TV that finished the last one, once its tracks are known
function castAdvance() {
  advanceWaits = null;
  if (castAdvanceHost) { const h = castAdvanceHost; castAdvanceHost = null; showSpinner(); soda.cast.load(h); }
  if (dlnaAdvanceRef) { const r = dlnaAdvanceRef; dlnaAdvanceRef = null; showSpinner(); loadOverDlna(r); }
  if (airplayAdvance) { airplayAdvance = false; soda.airplay.rejoin(); }
}
soda.airplay.onEvent((ev) => {
  switch (ev.type) {
    case 'routes': routesAvailable = ev.available; refreshAir(); break;
    case 'castable':
      castable = !!ev.castable; refreshAir();
      // Auto-next while casting: the next episode just became castable → resume casting it to the same
      // TV without the user reopening the menu. Consumed once (cleared so a later load can't re-trigger).
      advanceWaits = null;
      if (castable && ev.unprepared && (castAdvanceHost || dlnaAdvanceRef)) {
        // Said the moment the film was asked for, before mpv has opened it (no AirPlay here). Cast then, it went out in
        // its first audio track: the show's own language is picked once its tracks are known (onTrackList).
        const wait = advanceWaits = {};
        setTimeout(() => { if (advanceWaits === wait) castAdvance(); }, 10000); // mpv cannot open it: the TV may
      } else if (castable) castAdvance();
      break;
    case 'external': if (ev.active) enterCasting(); else { if (engine === 'airplay') handBack(false); exitCasting(); } break;
    // Sent before 'external' when the handoff has to wait for the remux, so enterCasting reads it.
    case 'preparing':
      airPreparing = !!ev.active;
      if (airPreparing && engine === 'airplay') castOverlay.classList.add('connecting');
      if (engine === 'airplay') castOverlay.querySelector('.cast-text').textContent = airPreparing ? 'Getting the TV ready…' : 'Playing on AirPlay';
      if (!ev.active && ev.message) toast(ev.message, 6000, 'warning');
      break;
    case 'time':
      if (engine !== 'airplay') break;
      if (st.ended && ev.dur > 0 && ev.cur < ev.dur - 2) { // the TV is playing it again (Replay, or a seek back)
        st.ended = false; castOverlay.querySelector('.cast-text').textContent = 'Playing on AirPlay'; setCastOverlayState('playing');
        soda.power.block(); // showEnded let it go
      }
      updateRemoteTime(ev.cur, ev.dur);
      break;
    case 'status': if (engine === 'airplay' && btnAudio.classList.contains('hidden') && btnSubs.classList.contains('hidden')) populateAirTracks(); break; // ready-to-play → groups likely arrived
    case 'ended':
      if (engine !== 'airplay') break;
      // Up Next on the Mac while the TV holds the last frame. If the next item is taken: leave AirPlay first (so
      // the route going quiet as the next file loads is not taken for the TV dropping out), then the next item
      // loads here and rejoins the route ('castable' above). Cancel or nothing next: Replay, still on the TV.
      tvAdvance = () => { airplayAdvance = true; exitCasting(); };
      onEnded(true);
      castOverlay.querySelector('.cast-text').textContent = 'Finished on AirPlay'; // the TV holds the last frame; enterCasting resets it
      setCastOverlayState('finished');
      break;
    case 'error':
      console.warn('[airplay]', ev.message);
      hideSpinner();
      if (engine === 'airplay') { handBack(false); exitCasting(); } // main already resumed local playback
      toast('AirPlay: ' + (ev.message || 'playback failed'), 3000, 'error'); flashCastError();
      break;
  }
});
castStop.addEventListener('click', () => {
  if (engine === 'receiver') { leaveReceiver(true); return; }
  handBack(true);
  if (engine === 'chromecast') { soda.cast.stop(); exitChromecast(); }
  else if (engine === 'dlna') { soda.dlna.stop(); exitChromecast(); } // was falling through to airplay → DLNA never stopped (Audit H4)
  else { soda.airplay.stop(); exitCasting(); }
});

// ---- Google Cast (Chromecast / LG webOS) ----
const castBtn = $('#cast'), castBtnIc = $('#cast-ic'), menuCast = $('#menu-cast'), castList = menuCast.querySelector('.list');
// A cast or discovery that just failed marks the button for a few seconds, then it goes back to what it was.
let castErrorUntil = 0, castErrorTimer = null;
function flashCastError() {
  castErrorUntil = Date.now() + 6000; paintCastButton();
  clearTimeout(castErrorTimer); castErrorTimer = setTimeout(paintCastButton, 6100);
}
// The menu is anchored to the bottom, so a row appearing above the AirPlay row (a TV asking to pair, a
// device found late) moves it. The picker is a native view laid over that row and has to follow.
if (typeof ResizeObserver === 'function') {
  new ResizeObserver(() => { if (pickerShown) requestAnimationFrame(placePicker); }).observe(menuCast);
}
menuCast.addEventListener('scroll', () => { if (pickerShown) requestAnimationFrame(placePicker); }, { passive: true });

let castDevices = [], dlnaDevices = [], castDiscovering = false;
let castDiscovery = { phase: 'idle' }, dlnaDiscovery = { phase: 'idle' };
function renderDiscoveryStatus() {
  const text = SpritzDiscoveryStatus.describe(castDiscovery, 'cast') + '\n' + SpritzDiscoveryStatus.describe(dlnaDiscovery, 'dlna');
  ['home-discovery', 'cast-discovery'].forEach(id => { $('#' + id).textContent = text; });
  const busy = castDiscovery.phase === 'searching' || dlnaDiscovery.phase === 'searching';
  ['home-discovery-retry', 'cast-discovery-retry'].forEach(id => { $('#' + id).disabled = busy; });
  paintCastButton();
}
function retryTvDiscovery() {
  castDiscovery = dlnaDiscovery = { phase: 'searching', found: 0 };
  castDiscovering = true;
  renderDiscoveryStatus();
  soda.cast.discover(true); soda.dlna.discover(true);
}
$('#home-discovery-retry').addEventListener('click', retryTvDiscovery);
$('#cast-discovery-retry').addEventListener('click', retryTvDiscovery);
renderDiscoveryStatus();
let castHost = null;        // host of the active Chromecast session (for auto-next re-cast)
let castAdvanceHost = null; // set when a cast finished and we're routing the next item to re-cast to this host
let dlnaRef = null, dlnaAdvanceRef = null; // the same two for DLNA: the TV's description URL
let airplayAdvance = false; // the same for AirPlay: rejoin the route macOS still has selected
let receiverAdvanceId = null; // the same for Spritz Receiver: the TV that finished, waiting for the next file to load
// Eligibility: a TV-fetchable source + at least one discovered device (Chromecast OR DLNA).
// The SAME TV often shows up as both a Cast target and a DLNA renderer. The DLNA route plays the ORIGINAL
// file natively — full 4K HEVC / HDR / Dolby Vision, surround audio, the TV's own subtitle/language menus,
// no transcode — so it is listed first for that TV. cast-routes.js decides the order and what each row says
// (DLNA vs Google Cast), and demotes a Cast route that recently failed to connect.
const castFailures = {};       // host -> when a Google Cast connect last failed (this session only)
let lastCastAttempt = null;    // { name, host, hasDlna } of the Cast route the person last chose
function allDevices() {
  return SpritzCastRoutes.describeRoutes({ casts: castDevices, dlnas: dlnaDevices, failures: castFailures, now: Date.now() });
}
function refreshCast() {
  // Start discovery as soon as ANY media loads — NOT gated on castable. The eureka /24 sweep
  // (the only way LG webOS is found) then runs concurrently with the slow HLS probe+remux, so
  // devices are already warm when castable flips, instead of starting a fresh sweep only after.
  const loaded = engine === 'mpv' && st.loaded;
  if (loaded && !castDiscovering) { castDiscovering = true; soda.cast.discover(); soda.dlna.discover(); }
  // ONE Cast/AirPlay button: show whenever the source is castable + playing. AirPlay is ALWAYS
  // offered (first menu row, backed by the native picker); Chromecast/DLNA rows are added as
  // discovery finds them — so the button no longer waits on a device being discovered first.
  // The cast button also appears when a Spritz Receiver needs attention, even with nothing playing:
  // a television waiting to be paired has to be reachable, and pairing is not a thing you do halfway
  // through a film. Found on hardware — with no media open there was no menu, and therefore no way
  // to pair from the real application at all.
  const receiverNeedsUi = (typeof receiverPending !== 'undefined' && receiverPending.length > 0)
    || (typeof receiverTargets !== 'undefined' && receiverTargets.length > 0);
  // While a film plays on a TV the button stays, showing which route (it was hidden, so the bar never said so).
  const casting = engine !== 'mpv';
  castBtn.classList.toggle('hidden', !(casting || (castable && loaded) || receiverNeedsUi));
  paintCastButton();
}
// Direction B: device + badge. Error > casting (per route, screen lit) > a TV waiting to pair > searching > idle.
function paintCastButton() {
  if (!castIconsReady || !castBtnIc) return;
  const s = SpritzCastIcons.toolbarState({
    engine, error: castErrorUntil > Date.now(),
    attention: typeof receiverPending !== 'undefined' && receiverPending.length > 0,
    discovering: castDiscovery.phase === 'searching' || dlnaDiscovery.phase === 'searching' });
  castBtn.classList.toggle('casting', s.name.startsWith('active-'));
  castBtn.classList.toggle('cast-error', s.name === 'error');
  castBtn.title = s.label; castBtn.setAttribute && castBtn.setAttribute('aria-label', s.label);
  if (castBtnState === s.name) return; // repaint only on change: the searching dots must not restart every event
  castBtnState = s.name; castBtnIc.innerHTML = s.svg;
}
// 4K source? (mpv reports the decoded size; 2160/3840 ≫ 1080p so a midpoint threshold is safe.)
function is4kSource() { return st.vh >= 1500 || st.vw >= 2600; }
// The DLNA endpoint for the SAME TV as a Chromecast host, if discovered (so we can prefer it).
const dlnaHostOf = (ref) => { try { return new URL(ref).hostname; } catch (e) { return null; } };
function dlnaRefForHost(host) {
  const d = dlnaDevices.find((x) => dlnaHostOf(x.location) === host);
  return d ? d.location : null;
}
// The film last sent over DLNA, and to which TV. A 4K file goes there even when Google Cast is picked, but only once:
// whoever picks Google Cast after that has seen what DLNA did with this film (refused it, as some TVs do with Dolby
// Vision, or left out its image-based subtitles), and sending it the same way again would leave no way to Google Cast.
let dlnaTried = null; // { film: its path, host }
function loadOverDlna(ref) { dlnaTried = { film: currentLocalPath, host: dlnaHostOf(ref) }; soda.dlna.load(ref); }
const triedOverDlna = (host) => !!dlnaTried && dlnaTried.film === currentLocalPath && dlnaTried.host === host;
// ---- Spritz Receivers --------------------------------------------------------------------------
//
// A receiver is another row in the same cast menu: to the viewer, choosing the LG in the living room
// is the same kind of choice whether it speaks AirPlay, Chromecast or Spritz's own protocol.
//
// The renderer holds IDS and status only. It never sees a credential and never sees a pairing code —
// the code is on the television's screen, and the human types it here. Everything that could grant
// authority happens in the main process.
let receiverSelection = 0, activeReceiver = null;
function enterReceiver(target, mediaId) {
  activeReceiver = { id: target.id, mediaId, source: sourceIntent, position: st.currentTime, name: target.name || 'TV' };
  if (typeof currentKey !== 'undefined' && currentKey && soda.receiver.noteLast) soda.receiver.noteLast(target.id, currentKey, currentTitle, tvNextEpisode(), tvPackFiles()); // "You stopped here" / "Up next" on this TV
  if (typeof castStarted === 'function') castStarted(); // playing on the TV is not ended: a mid-film stop there must come back paused (rc.19 audit #13)
  setPlaybackEngine('receiver');
  soda.player.pause();
  document.body.classList.add('casting'); setCastRoute('receiver');
  // The film has been sent, which is not yet playing: the badge breathes (setCastRoute) and the words say so until this
  // TV reports that it has the film (syncReceiverPlayback). It used to say "Playing on" from here.
  castOverlay.querySelector('.cast-text').textContent = 'Starting on ' + (target.name || 'TV') + '…';
  setStopControl('receiver');
  castOverlay.classList.remove('hidden'); hideSpinner();
  if (typeof setCastOverlayState === 'function') setCastOverlayState('playing'); // a failed cast's error mark must not carry over
  castOverlay.classList.add('connecting'); // and the badge breathes until this TV has the film (castReached)
  showPicker(false); refreshCast(); // the Cast button stays, showing the route
  btnAudio.classList.remove('hidden'); btnSubs.classList.remove('hidden');
  if (typeof receiverTrackMenus === 'function') receiverTrackMenus({ epoch: null, tracks: { audio: [], subtitles: [] } });
  volSlider.disabled = muteBtn.disabled = true;
  controls.classList.remove('idle'); document.body.style.cursor = 'default';
  syncReceiverPlayback();
  tellTvNext();
  if (takeEarlyReceiverFailure(target.id, mediaId)) releaseFromReceiver('failed'); // the TV failed before this switch completed
}
async function receiverControl(command, arg) {
  const owner = activeReceiver;
  if (engine !== 'receiver' || !owner || owner.source !== sourceIntent) return;
  try {
    const result = await soda.receiver.command(owner.id, command, arg);
    if (activeReceiver !== owner || engine !== 'receiver') return;
    if (!result || !result.ok) toast((result && result.why) || 'Receiver command failed', 3500, 'error');
  } catch (e) { if (activeReceiver === owner) toast('Receiver command failed', 3500, 'error'); }
}
function receiverTrackMenus(p) {
  if (!p.tracks || !activeReceiver) return;
  const signature = JSON.stringify(p.tracks);
  if (activeReceiver.trackSignature === signature) return;
  activeReceiver.trackSignature = signature;
  const owner = activeReceiver, epoch = p.epoch;
  const choose = (kind, id) => {
    if (activeReceiver !== owner || engine !== 'receiver') return;
    receiverControl('select-track', { mediaId: owner.mediaId, epoch, kind, trackId: id }); closeMenus();
  };
  audioList.innerHTML = '';
  p.tracks.audio.forEach(t => {
    const li = document.createElement('li'); li.textContent = trackLabel(t, 'Audio');
    li.classList.toggle('active', t.selected); li.onclick = () => choose('audio', t.id); audioList.appendChild(li);
  });
  btnAudio.classList.remove('hidden');
  if (!p.tracks.audio.length) { const li = document.createElement('li'); li.textContent = 'No audio tracks reported by TV'; audioList.appendChild(li); }
  subList.querySelectorAll('li[data-track], li.cast-subsync').forEach(n => n.remove());
  const off = subList.querySelector('li[data-sid="off"]');
  off.classList.toggle('active', !p.tracks.subtitles.some(t => t.selected)); off.onclick = () => choose('subtitle', 'off');
  p.tracks.subtitles.forEach(t => {
    const li = document.createElement('li'); li.dataset.track = t.id; li.textContent = trackLabel(t, 'Subtitle');
    li.classList.toggle('active', t.selected); li.onclick = () => choose('subtitle', t.id); subList.appendChild(li);
  });
  btnSubs.classList.remove('hidden');
  if (!p.tracks.subtitles.length) { const li = document.createElement('li'); li.dataset.track = 'unavailable'; li.textContent = 'No subtitles reported by TV'; subList.appendChild(li); }
}
function syncReceiverPlayback() {
  if (engine !== 'receiver' || !activeReceiver || activeReceiver.source !== sourceIntent) return;
  const target = receiverTargets.find(r => r.id === activeReceiver.id), p = target && target.playback;
  seek.disabled = !target || target.status !== 'online';
  if (typeof tvInTouch === 'function') tvInTouch(!!target && target.status === 'online');
  // The television let go of the film by itself: Back or Stop on its remote, or a fatal media error.
  // Both report idle with mediaId:null, and the main process has already torn the stream down. Only
  // believed once this TV has reported holding THIS film — until then an idle report may be the
  // one from before the load arrived. (A replacement load never reports idle in between.)
  if (p && activeReceiver.confirmed && p.state === 'idle' && p.mediaId === null) { releaseFromReceiver(); return; }
  if (!p || p.mediaId !== activeReceiver.mediaId) return;
  if (!activeReceiver.confirmed && typeof tvHasTheFilm === 'function') tvHasTheFilm(target);
  activeReceiver.confirmed = true;
  if (p.state === 'ended') { if (!activeReceiver.finished) { activeReceiver.finished = true; receiverFinished(target); } return; }
  if (typeof awayHeardPlaying === 'function') awayHeardPlaying(p);
  if (typeof receiverTrackMenus === 'function') receiverTrackMenus(p);
  if (p.state === 'playing' || (Number.isFinite(p.currentTime) && p.currentTime > 0)) castReached();
  if (p.state === 'playing' || p.state === 'paused') st.paused = p.state === 'paused';
  else if (typeof p.paused === 'boolean') st.paused = p.paused;
  if (Number.isFinite(p.currentTime) && p.currentTime >= 0) { st.currentTime = p.currentTime; activeReceiver.position = p.currentTime; }
  if (Number.isFinite(p.durationSec) && p.durationSec > 0) st.duration = p.durationSec;
  showIcon(st.paused ? 'play' : 'pause');
  seek.disabled = target.status !== 'online';
  updateRemoteTime(st.currentTime, st.duration);
  if (activeReceiver.outOfTouch && typeof tvInTouch === 'function') tvInTouch(false);
}
async function leaveReceiver(resumeLocal, holdTv) {
  const owner = activeReceiver, position = owner && owner.position;
  if (!owner) return;
  const request = ++receiverSelection;
  if (!resumeLocal) {
    activeReceiver = null;
    setPlaybackEngine('mpv'); document.body.classList.remove('casting'); castOverlay.classList.add('hidden');
    volSlider.disabled = muteBtn.disabled = false;
    if (!holdTv) soda.receiver.command(owner.id, 'stop').catch(() => {});
    return;
  }
  let result;
  try { result = await soda.receiver.command(owner.id, 'stop'); } catch (e) { result = { ok: false }; }
  if (activeReceiver !== owner || request !== receiverSelection) return;
  if (resumeLocal && !(result && (result.ok || result.away))) { toast('Could not stop receiver; retry Return to Mac', 3500, 'error'); return; }
  activeReceiver = null;
  setPlaybackEngine('mpv'); document.body.classList.remove('casting'); castOverlay.classList.add('hidden');
  volSlider.disabled = muteBtn.disabled = false;
  refreshCast();
  if (resumeLocal && owner.source === sourceIntent) {
    if (typeof restoreLocalTrackMenus === 'function') restoreLocalTrackMenus();
    restoreReceiverPosition(position, true); if (owner.confirmed && position > 1) resumeFloor = 0; // it played there: that answered any offer
    saveProgress(position, true); // its place, now: the saves on the way are up to 5 s apart, and none follows while it is paused here
  }
}
// The receiver is already idle, so this is Return to Mac without the Stop command. A Return to Mac
// still awaiting its reply sees activeReceiver !== owner and does nothing more.
function releaseFromReceiver(lost = false) {
  const owner = activeReceiver;
  if (!owner) return;
  activeReceiver = null;
  if (!lost && owner.away) lost = 'away'; // it said it left Spritz first: the note names that, not "The TV stopped" 
  setPlaybackEngine('mpv'); document.body.classList.remove('casting'); castOverlay.classList.add('hidden');
  volSlider.disabled = muteBtn.disabled = false;
  refreshCast();
  if (owner.source === sourceIntent) {
    if (typeof restoreLocalTrackMenus === 'function') restoreLocalTrackMenus();
    restoreReceiverPosition(owner.position, false, lost); if (owner.confirmed && owner.position > 1) resumeFloor = 0; // as Return to Mac
    saveProgress(owner.position, true);
  }
}
// The receiver app was quit on the TV mid-film: it closed its session, so no idle report will come. Same as
// Stop on its remote, once it had reported holding this film.
// A fatal error on the TV for this film. It names the film, so unlike an idle report it needs no prior
// confirmation: a TV that fails while still loading (seen on the LG 2026-12-18, "Format error") never confirms,
// and the window sat on "Playing on TV" with nothing playing anywhere. Bring the film back, paused, with a card
// that says the TV couldn't play it. One that arrives before the switch to the TV completes is held for
// enterReceiver; non-fatal errors (autoplay refusal) are not stops.
let earlyReceiverFailure = null;
function receiverPlaybackFailed(error) {
  if (!error || !error.fatal) return false;
  const a = activeReceiver;
  if (a && a.id === error.receiverId) {
    if (error.mediaId != null && error.mediaId !== a.mediaId) return false;
    releaseFromReceiver('failed');
    return true;
  }
  if (error.mediaId != null) earlyReceiverFailure = { receiverId: error.receiverId, mediaId: error.mediaId, at: Date.now() };
  return false;
}
function takeEarlyReceiverFailure(id, mediaId) {
  const e = earlyReceiverFailure;
  earlyReceiverFailure = null;
  return !!(e && e.receiverId === id && e.mediaId === mediaId && Date.now() - e.at < 60000);
}
function receiverClosed(id, lost, mediaId) {
  // Confirmed, or named: the app can also be quit while the film is still loading.
  if (!(activeReceiver && activeReceiver.id === id && (activeReceiver.confirmed || (mediaId && activeReceiver.mediaId === mediaId)))) return;
  // lost: switched off, or off the network, for two minutes (receiver-service.js LOST_AFTER_MS). The hand-back
  // note says so; a toast on top of it said "playing here instead" while the film came back paused (review rx-2).
  releaseFromReceiver(!!lost);
}
// ---- TV left Spritz (2026-12-21; scope SCOPE-tv-platform item 6) ----
// Home, another input or app, or sleep suspends the TV page; it says so at once instead of the Mac finding out when
// the socket times out. The cast line says the TV left and the film shows paused (the TV froze it); nothing is
// stopped or relaunched from here. Back in Spritz restores the line; the TV's own reports take over again.
function tvAway(ev) {
  if (!ev || engine !== 'receiver' || !activeReceiver || activeReceiver.id !== ev.receiverId) return;
  const t = receiverTargets.find((r) => r.id === ev.receiverId), name = (t && t.name) || 'TV';
  activeReceiver.away = !!ev.hidden;
  castOverlay.querySelector('.cast-text').textContent = ev.hidden ? name + ' left Spritz · paused there' : 'Playing on ' + name;
  if (ev.hidden) st.paused = true;
}
// The TV playing this film is proof it is back in Spritz, if its "back" message was lost (review 2026-12-21 #1).
function awayHeardPlaying(p) {
  if (activeReceiver && activeReceiver.away && p && p.state === 'playing') tvAway({ receiverId: activeReceiver.id, hidden: false });
}
// ---- end TV left Spritz ----
// The TV finished this film. As DLNA and Google Cast (F3 part A, rc.19): release the finished session, then Up
// Next on the Mac. If the next item is taken, it is sent to the same TV once it has loaded here
// (continueOnReceiver, from file-loaded). Nothing next, or Cancel → Replay.
function receiverFinished(target) {
  tvUpNext = target.id; // held on its ended film for the Up Next card; showEnded lets it go if nothing follows
  leaveReceiver(false, true);
  tvAdvance = () => { receiverAdvanceId = target.id; };
  onEnded(true); // forgets the resume point, and counts toward "Still watching?" if the card plays on
}
// "Up next" on the TV: the next episode of the torrent pack now playing, which only the window knows, or null.
// The torrent pack now playing, as its files ({ name, index }), so the TV's Ready screen can list its episodes after
// the torrent stops (the Mac keeps no pack list of its own). Null for a single file, a folder or a queue.
function tvPackFiles() {
  if (typeof torrentQueue === 'undefined' || !torrentBase || torrentQueue.length < 2) return null;
  return torrentQueue.slice(0, 500).map((f) => ({ name: f.name, index: f.index }));
}
// A folder's next episode the Mac finds itself.
function tvNextEpisode() {
  if (typeof torrentQueue === 'undefined' || !torrentBase || torrentQueue.length < 2 || torrentIdx < 0 || torrentIdx >= torrentQueue.length - 1) return null;
  const f = torrentQueue[torrentIdx + 1];
  return { key: SpritzEpisodeKey.make(torrentBase, f.index), title: f.name };
}
// ---- TV episode keys (CH+ / CH−, 2026-12-21, mockup tv-redesign/episode-keys) ----
// The episode before or after the one playing, in the list the Mac's own Previous / Next buttons walk (season pack,
// then queue, then the folder), strictly in order: a remote key names a direction, so shuffle and repeat do not apply.
// { title, go } or null.
// The queue as the viewer sees it: { srcs, now, go(i) } or null. The playing item removed from the queue
// (detachedQueueSource) still plays, so it keeps its place after the cursor, as Previous / Next treat it
// (review 2026-12-21 #6).
function queueEpisodes() {
  if (detachedQueueSource !== null && playQueue.length > 0) {
    const now = qIndex + 1;
    const srcs = playQueue.slice(0, now).concat([detachedQueueSource], playQueue.slice(now));
    return { srcs, now, go: (i) => activateQueueItem(i < now ? i : i - 1) };
  }
  if (playQueue.length > 1 && qIndex >= 0) return { srcs: playQueue.slice(), now: qIndex, go: (i) => activateQueueItem(i) };
  return null;
}
async function episodeTarget(dir) {
  const step = dir === 'next' ? 1 : -1;
  if (torrentQueue.length > 1 && torrentIdx >= 0) {
    const f = torrentQueue[torrentIdx + step];
    return f ? { title: f.name.replace(/\.[^.]+$/, ''), go: () => { showSpinner(); selectTorrentFile(f.index); } } : null;
  }
  const q = queueEpisodes();
  if (q) {
    const n = q.now + step;
    return n >= 0 && n < q.srcs.length ? { title: titleFromSrc(q.srcs[n]), go: () => q.go(n) } : null;
  }
  if (!currentLocalPath) return null;
  const info = await soda.fsSiblings(currentLocalPath).catch(() => null);
  const p = info && (dir === 'next' ? info.next : info.prev);
  // Opened as the folder's next episode is, so the hand-off to the TV survives the open.
  return p ? { title: titleFromSrc(p), go: () => routeSource(p, false, { autoNext: true }) } : null;
}
// The Spritz TV app asked (CH+ / CH−): name the episode (go: false) or play it (go: true). Only for the film this Mac
// is playing on that TV. Playing it is Up Next's hand-off: let the TV go without stopping it (its card stays up),
// open the episode here, and continueOnReceiver sends it to the same TV once it loads, at its resume point.
async function tvEpisode(ev) {
  if (!ev || (ev.dir !== 'next' && ev.dir !== 'prev')) return;
  const r = activeReceiver;
  if (!r || r.id !== ev.receiverId) return;
  const intent = sourceIntent;
  const t = await episodeTarget(ev.dir);
  if (intent !== sourceIntent || activeReceiver !== r) return;
  if (!t) { soda.receiver.command(r.id, 'episode', { dir: ev.dir, none: true }).catch(() => {}); return; }
  if (!ev.go) { soda.receiver.command(r.id, 'episode', { dir: ev.dir, title: t.title }).catch(() => {}); return; }
  noteInput();
  leaveReceiver(false, true);
  receiverAdvanceId = r.id; tvRequest.begin(r.id, 'episode', ev.req);
  t.go();
}
// The episode picker (TV, during a film; mockup tv-redesign/episodes C): every file in the same list, in order, and
// which is playing. { names, now, go(i) } or null. Names are file names; the main process labels them.
async function episodeList() {
  if (torrentQueue.length > 1 && torrentIdx >= 0) {
    const q = torrentQueue.slice();
    return { names: q.map((f) => f.name), now: torrentIdx, go: (i) => { showSpinner(); selectTorrentFile(q[i].index); } };
  }
  const q = queueEpisodes();
  if (q) return { names: q.srcs.map((s) => SpritzLocalPath.baseName(String(s), PLATFORM)), now: q.now, go: q.go };
  if (!currentLocalPath) return null;
  const info = await soda.fsSiblings(currentLocalPath).catch(() => null);
  if (!info || !Array.isArray(info.files) || info.files.length < 2 || !(info.index >= 0)) return null;
  // On Windows the folder and the name are joined as main joins them (path.join): with "\", the folder's own "/" made
  // "\" and doubled ones single. A file picked here then has the key it has when main names it as the next episode.
  const fileIn = (name) => PLATFORM !== 'win32' ? info.dir + '/' + name
    : info.dir.replace(/\//g, '\\').replace(/(?!^)\\+/g, '\\').replace(/\\$/, '') + '\\' + name;
  return { names: info.files.slice(), now: info.index, go: (i) => routeSource(fileIn(info.files[i]), false, { autoNext: true }) };
}
// Sent once the TV holds the film. Nothing for a single file: the TV then shows no Episodes button.
async function sendEpisodeList(r, mediaId) {
  const intent = sourceIntent;
  const l = await episodeList().catch(() => null); // a list is a bonus: never let it break the cast
  if (!l || l.names.length < 2 || intent !== sourceIntent) return;
  episodesSent = { receiverId: r.id, mediaId, names: l.names.slice() };
  soda.receiver.command(r.id, 'episodes', { mediaId, names: l.names, now: l.now }).catch(() => {});
}
// What the TV was last sent: a row number means a file only in that list. If the queue or folder changed since, the
// pick is not played and the TV gets the list as it is now (review 2026-12-21 #6).
let episodesSent = null;
// The viewer picked a row (an index into the full list). As CH+ twice: the TV keeps its card, the Mac switches.
async function tvEpisodePick(ev) {
  const r = activeReceiver;
  if (!ev || !r || r.id !== ev.receiverId || !Number.isInteger(ev.play)) return;
  const intent = sourceIntent;
  const l = await episodeList();
  if (!l || intent !== sourceIntent || activeReceiver !== r) return;
  const sent = episodesSent;
  if (!sent || sent.receiverId !== r.id) return;
  if (JSON.stringify(sent.names) !== JSON.stringify(l.names)) { tvRequest.refuse(r.id, 'episodes', 'changed', ev.req); sendEpisodeList(r, sent.mediaId); return; }
  if (ev.play === l.now || ev.play < 0 || ev.play >= l.names.length) return;
  noteInput();
  leaveReceiver(false, true);
  receiverAdvanceId = r.id; tvRequest.begin(r.id, 'episodes', ev.req);
  l.go(ev.play);
}
// ---- end TV episode keys ----
// "You stopped here" on the TV (2026-12-15): the viewer chose Resume or Start over there. `ev.key` is the film this
// Mac offered that TV (main/receiver-last.js), never a name the TV chose. A TV takes over the film or show this Mac is
// playing on its own screen (decided 2026-12-21), but not another one, nor a film already on a TV.
// Why this Mac will not play `ev` on the TV now, or null.
function tvFilmBusy(ev) {
  // Casting anywhere else (AirPlay, Google Cast, DLNA) is busy too: replacing that film would leave its cast behind.
  if (activeReceiver || engine !== 'mpv') return 'casting';
  if (!currentKey || st.paused || st.ended || currentKey === ev.key) return null;
  const now = SpritzEpisodeKey.split(currentKey), want = SpritzEpisodeKey.split(ev.key);
  const samePack = now.fileIndex !== null && want.fileIndex !== null && now.src === want.src;
  return samePack || SpritzTvRequest.sameShow(currentTitle, ev.title) ? null : 'playing';
}
function carryOnFromTv(ev) {
  const r = receiverTargets.find((t) => t.id === ev.receiverId);
  if (!r || r.status !== 'online') return;
  const busy = tvFilmBusy(ev);
  if (busy) { tvRequest.refuse(r.id, 'carryon', busy, ev.req); toast((r.name || 'The TV') + ' asked to play ' + (ev.title || 'a film') + ', but something is playing', 4000, 'info'); return; }
  if (currentKey === ev.key && resumeReady && st.loaded) { // the film the Mac holds (the TV stopped it): straight back
    tvRequest.begin(r.id, 'carryon', ev.req);
    soda.player.pause();
    playOnReceiver(r, { startSec: ev.resume ? st.currentTime : 0 });
    return;
  }
  // Still opening here: sent now, the TV was given a stream that did not exist yet (404, 2026-12-21). It goes to the
  // TV once it loads. A film that was stopped or failed to open is not open at all, and is opened again below.
  if (currentKey === ev.key && !resumeReady && filmOpening) {
    pendingResume = ev.resume ? currentKey : null; pendingFresh = ev.resume ? null : currentKey;
    receiverAdvanceId = r.id; tvRequest.begin(r.id, 'carryon', ev.req);
    return;
  }
  const ek = SpritzEpisodeKey.split(ev.key);
  const opts = ev.resume ? { resume: true } : { fresh: true };
  if (ek.fileIndex !== null) opts.fileIndex = ek.fileIndex;
  routeSource(ek.src, false, opts);
  // After the open, not before: routeSource clears any pending hand-off on a manual open (review 2026-12-15). Once
  // the film loads, continueOnReceiver hands it to this TV (#214).
  receiverAdvanceId = ev.receiverId; tvRequest.begin(r.id, 'carryon', ev.req);
}
// Stop on the TV while the next film is still opening here (assessment 2026-12-21 X2). The Mac has already let go of
// the TV by then, so its idle report says nothing about this film. The mark replaces the pending hand-off, so
// whatever clears or restarts a hand-off (opening something else, a later episode) clears the mark too.
const STOPPED_ON_TV = 'stopped-on-tv';
function receiverStopped(id, mediaId) {
  if (receiverAdvanceId && receiverAdvanceId === id) { receiverAdvanceId = STOPPED_ON_TV; tvRequest.done(); }
  // Before the picture the TV has confirmed nothing, so syncReceiverPlayback does not believe its idle report. This
  // names the film, so it needs no confirmation.
  const a = activeReceiver;
  if (a && a.id === id && !a.confirmed && mediaId && a.mediaId === mediaId && a.source === sourceIntent) releaseFromReceiver();
}
// Cancel on the TV: stop opening it here too. A stream being prepared for the TV, or just sent, is dropped first. While the
// film is only opening here the TV holds nothing, and a stop could cross with its next request.
function tvCancel(ev) {
  const at = ev && tvRequest.cancel(ev.receiverId, ev.req);
  if (!at) return;
  if (at !== 'opening') soda.receiver.command(ev.receiverId, 'stop').catch(() => {});
  stop();
}
async function continueOnReceiver(startAt) {
  const id = receiverAdvanceId; receiverAdvanceId = null;
  if (typeof toastOver === 'function') toastOver('tv-wait');
  if (!id) return;
  if (id === STOPPED_ON_TV) { soda.player.pause(); toast('Stopped on the TV, so the next episode is paused here', 4000, 'info'); return; }
  const r = receiverTargets.find((t) => t.id === id);
  if (!r || r.status !== 'online') { tvRequest.done(); soda.receiver.command(id, 'let-go').catch(() => {}); toast('The TV is no longer connected, so the next episode is playing here', 4000, 'info'); return; }
  soda.player.pause(); // it plays on the TV, not here
  await playOnReceiver(r, typeof startAt === 'number' && startAt >= 0 ? { startSec: startAt } : undefined);
}
// The Spritz TV last picked. What still fails on another one (the stream it was on has just closed) is not this one's news.
let receiverPicked = null; // '' once another kind of screen has the film
const leftBehind = (id) => receiverPicked !== null && id !== receiverPicked;
// The film moves from a Spritz TV to another screen: the TV is let go at the pick, as every other cast lets go of the old
// screen. Meanwhile the film waits here at its place, and stays if the new one cannot take it.
function waitHere(from, holdTv) {
  leaveReceiver(false, holdTv); refreshCast(); restoreLocalTrackMenus();
  restoreReceiverPosition(from.position, false, 'moving');
}
// Another kind of screen takes the film. Main tells the Spritz TV that has it, or was to get it, to stop.
function leaveReceiverForCast() {
  receiverPicked = ''; receiverAdvanceId = null; ++receiverSelection; tvRequest.end('replaced');
  if (typeof tvGettingReady === 'function') tvGettingReady(null, false); // another screen was picked: nobody waits for that TV now
  if (engine === 'receiver') waitHere(activeReceiver, true);
}
// A Spritz TV picked in the cast menu. While a film is still opening, the main process has the film before it, and sent
// that one (LG 2026-12-23: a torrent opened, the TV picked a second later). The new film goes there once it has loaded,
// as one that a TV asked for does.
function pickReceiver(r) {
  if (!filmOpening || resumeReady) {
    receiverAdvanceId = null;
    // "Resume from…" still showing: picking a TV takes the offer (decided 2026-12-23). The film started there on the
    // first seconds, the offer stayed on a screen nobody was watching, and the TV's saves wrote over the place.
    const at = resumeBtn.classList.contains('hidden') ? undefined : takeResumeOffer();
    playOnReceiver(r, typeof at === 'number' ? { startSec: at } : undefined); return;
  }
  castAdvanceHost = null; dlnaAdvanceRef = null; airplayAdvance = false; // no other screen gets it as well
  receiverAdvanceId = receiverPicked = r.id;
  toast('It will play on ' + (r.name || 'the TV') + ' as soon as it has opened', 4000, 'info', 'tv-wait');
}
async function playOnReceiver(r, opts) {
  const from = engine === 'receiver' && activeReceiver.id !== r.id ? activeReceiver : null;
  if (from) { waitHere(from); opts = { startSec: from.position }; }
  else if (engine !== 'mpv') { // any other cast: main ends it and reloads the film here ('moving')
    st.currentTime = lastRemoteAt || st.currentTime;
    if (engine === 'airplay') exitCasting(); else exitChromecast();
  }
  if (castWatchdog) hideSpinner(); // a Google Cast or DLNA TV that was still to answer is no longer waited for
  castAdvanceHost = null; dlnaAdvanceRef = null; airplayAdvance = false; // nor does the next episode go there
  receiverPicked = r.id;
  const owner = subtitleOwner(), request = ++receiverSelection;
  const req = tvRequest.preparing(r.id);
  if (req !== undefined) opts = Object.assign({}, opts, { req }); // the TV's number, when it asked for this film
  // The film is prepared for the TV now, which took 0.6 to 7.7 s in real use, and the window used to say nothing at all
  // until it said "Playing on". A spinner and the reason, as the other routes have. See test/tv-getting-ready-words.test.js.
  if (typeof tvGettingReady === 'function') tvGettingReady(r, true);
  const prepared = () => { if (request === receiverSelection && typeof tvGettingReady === 'function') tvGettingReady(r, false); }; // a newer pick has its own
  const subLang = await receiverSubLang(), audioLang = typeof receiverAudioLang === 'function' ? await receiverAudioLang() : undefined;
  if (!ownsSubtitle(owner) || request !== receiverSelection) return void prepared();
  const res = await soda.receiver.play(r.id, subLang || audioLang ? Object.assign({}, opts, subLang && { subLang }, audioLang && { audioLang }) : opts);
  prepared();
  if (!ownsSubtitle(owner) || request !== receiverSelection || res && res.elsewhere) return; // elsewhere: AirPlay took it, and says so itself
  if (!res || !res.ok) {
    tvRequest.end('prepare'); toast((res && res.why) || 'Could not send to that receiver', 3500, 'error'); flashCastError();
    staysHere();
  }
  else { tvRequest.done(); enterReceiver(r, res.mediaId); if (typeof sendEpisodeList === 'function') sendEpisodeList(r, res.mediaId); }
}
// The place is saved by those who end the cast (Stop on the TV, Return to Mac), not here: a film on its way to another
// screen is opened again on the Mac, and would then offer to resume.
function restoreReceiverPosition(position, byUser, lost = false) {
  soda.player.pause(); soda.player.seek(position); st.paused = true; showIcon('play');
  seek.disabled = false; // off while that TV was off the network, and mpv says "seekable" only when that changes
  noteRemoteTime(position); handBack(byUser, false, lost); // the film never left mpv, so no reload follows
}
let receiverTargets = [];
let receiverPending = [];
let receiverTargetRevision = 0, receiverPairingRevision = 0;
let receiverTargetRequest = 0, receiverPairingRequest = 0;
async function refreshReceiverState(includePending = true) {
  const targetRequest = ++receiverTargetRequest, targetsAt = receiverTargetRevision;
  const pairingRequest = includePending ? ++receiverPairingRequest : receiverPairingRequest;
  const pairingAt = receiverPairingRevision;
  const targets = await soda.receiver.list();
  if (targetRequest === receiverTargetRequest && targetsAt === receiverTargetRevision) receiverTargets = targets;
  if (includePending) {
    const pending = await soda.receiver.pending();
    if (pairingRequest === receiverPairingRequest && pairingAt === receiverPairingRevision) receiverPending = pending;
  }
}

function renderReceivers() {
  const section = document.getElementById('receiver-section');
  const list = document.getElementById('receiver-list');
  const pair = document.getElementById('receiver-pair');
  if (!section || !list || !pair) return;

  section.classList.toggle('hidden', receiverTargets.length === 0);
  // A Spritz Receiver that is online supports everything (audio and subtitles from the Mac or the TV), so it leads.
  document.getElementById('menu-cast').classList.toggle('receiver-first', receiverTargets.some((r) => r.status === 'online'));
  const rowsKey = JSON.stringify(receiverTargets.map((r) => [r.id, r.name, r.status === 'online']));
  if (rowsKey === receiverRowsKey) {
    receiverTargets.forEach((r, i) => { receiverStatusEls[i].textContent = receiverStatusText(r); paintReceiverIcon(receiverIconEls[i], r); });
  } else {
    receiverRowsKey = rowsKey; receiverStatusEls = []; receiverIconEls = [];
    list.innerHTML = '';
    receiverTargets.forEach((r) => {
      const li = document.createElement('li');
      li.className = 'cast-dev receiver-dev' + (r.status === 'online' ? '' : ' offline');
      const ic = document.createElement('span'); ic.className = 'cast-ic';
      paintReceiverIcon(ic, r); receiverIconEls.push(ic);
      li.appendChild(ic);
      const name = document.createElement('span');
      name.textContent = r.name;
      const right = document.createElement('span');
      const status = document.createElement('span');
      status.className = 'receiver-status' + (r.status === 'online' ? ' online' : '');
      status.textContent = receiverStatusText(r);
      receiverStatusEls.push(status);
      // No Forget here. This menu is for choosing where to play, and a Forget beside "ready" revoked the TV's only
      // pairing on one misclick (rc.19 audit #4). Forgetting lives on the home Devices list, behind a confirm.
      right.appendChild(status);
      li.appendChild(name);
      li.appendChild(right);
      const detail = document.createElement('div'); detail.className = 'cast-detail receiver-detail';
      detail.textContent = SpritzRouteHints.routeDetail('receiver');
      li.appendChild(detail);
      li.title = SpritzRouteHints.routeTooltip('receiver');
      if (r.status === 'online') {
        li.addEventListener('click', () => { closeMenus(); pickReceiver(r); });
      } else {
        li.title = 'This television is not connected to Spritz right now.'; // .offline: dashed frame, dimmed row
      }
      list.appendChild(li);
    });
  }

  // A television asking to be paired. Only one prompt at a time — pairing is a deliberate act, and a
  // queue of them would be a way to trick someone into approving the wrong screen.
  const p = receiverPending[0] || null;
  pair.classList.toggle('hidden', !p);
  if (p) {
    const nameEl = document.getElementById('receiver-pair-name');
    if (nameEl) nameEl.textContent = p.name || 'Spritz Receiver';
  }
}

// What the television is actually doing, from its own clock. `stalled` is deliberately not
// shown: measured on this hardware it fires at every segment boundary while playback is perfect,
// and surfacing it would invent a problem the viewer does not have.
function receiverStatusText(r) {
  return r.status === 'online'
    ? (r.playback && r.playback.state && r.playback.state !== 'idle'
      ? r.playback.state + (Number.isFinite(r.playback.currentTime) ? ' · ' + fmtTime(r.playback.currentTime) : '')
      : 'ready')
    : 'offline';
}
// What the cast-menu rows were last built from. While a film plays on the TV, a position report arrives every
// second and a 'targets' event on every waiting/stalled flag; rebuilding the rows for each one replaced the row
// under the pointer, so a click whose mousedown and mouseup straddled a rebuild was lost. Only the status text
// changes then, so only it is updated.
let receiverRowsKey = null, receiverStatusEls = [], receiverIconEls = [];
// The row's icon: bubbles badge; screen lit while it plays; dashed frame when offline. Rewritten only on change.
function receiverIconState(r) {
  if (r.status !== 'online') return 'offline';
  return r.playback && r.playback.state === 'playing' ? 'playing' : '';
}
function paintReceiverIcon(el, r) {
  const state = receiverIconState(r);
  if (!el || el.dataset.state === state) return;
  el.dataset.state = state; el.innerHTML = SpritzCastIcons.rowIcon('receiver', state);
}

let homePairFocusedFor = null; // the pairing request whose code field has already been given focus
// Every receiver event re-renders this block, several times a second while a film plays on the TV. The rows only
// show names, versions and online state, so they are rebuilt only when that text changes: rebuilding them each
// time replaced a Forget button under the pointer or keyboard focus. The address is asked of main (which walks
// os.networkInterfaces()) at most every 30 s rather than on every event.
let homeDevicesKey = null, homeAddressAt = -Infinity;

// The home-screen Devices block. The cast menu is for CHOOSING where to play; this is for pairing,
// status and forgetting — which must work with nothing open, because a television asking to pair
// does not wait for you to start a film.
function renderHomeDevices() {
  const box = document.getElementById('devices');
  const list = document.getElementById('devices-list');
  const pair = document.getElementById('home-pair');
  if (!box || !list || !pair) return;

  const pending = receiverPending[0] || null;
  // Always visible. It used to hide until a TV was paired or asking to pair, which left a first-time
  // user whose TV could not find this Mac with nowhere to read the address to type on the TV.
  box.classList.remove('hidden');
  box.classList.toggle('compact', receiverTargets.length === 0 && !pending);
  const empty = document.getElementById('devices-empty');
  if (empty) empty.classList.toggle('hidden', receiverTargets.length > 0 || !!pending);
  const installer = document.getElementById('devices-installer');
  if (installer && !installer.dataset.wired) {
    installer.dataset.wired = '1';
    installer.addEventListener('click', async (e) => {
      e.preventDefault();
      const r = await soda.receiver.revealInstaller().catch(() => ({ ok: false, why: 'Could not show the installer.' }));
      toast(r.ok ? 'Revealed ' + r.name : r.why, 3200);
    });
  }
  const addr = document.getElementById('devices-address');
  if (addr && window.soda && soda.receiver && soda.receiver.macAddress && Date.now() - homeAddressAt >= 30000) {
    homeAddressAt = Date.now();
    soda.receiver.macAddress().then((ip) => {
      addr.textContent = ip ? SpritzPlatformWords.say('If your TV can\u2019t find this Mac, type this address on the TV: ') + ip : '';
    }).catch(() => { homeAddressAt = -Infinity; });
  }

  const devicesKey = JSON.stringify(receiverTargets.map((r) => [r.id, r.name, r.version, r.status, r.status !== 'online' && r.lastSeen, r.versionStatus]));
  if (devicesKey !== homeDevicesKey) {
    homeDevicesKey = devicesKey;
    list.innerHTML = '';
    receiverTargets.forEach((r) => {
      const row = document.createElement('div');
      row.className = 'device-row';
      const left = document.createElement('div');
      const name = document.createElement('div');
      name.className = 'device-name';
      name.textContent = r.name;
      const meta = document.createElement('div');
      meta.className = 'device-meta';
      meta.textContent = 'Spritz Receiver' + (r.version ? ' ' + r.version : '') + ' · ' + (r.status === 'online' ? 'Paired • Online' : 'Paired • Offline') +
        (r.status !== 'online' && Number.isFinite(r.lastSeen) && r.lastSeen > 0
          ? ' · last seen ' + new Date(r.lastSeen).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '') +
        (r.versionStatus === 'update' ? ' · older than this Spritz — reinstall the receiver from the same release' : '');
      left.appendChild(name); left.appendChild(meta);
      // A real button, so the keyboard reaches it, and a confirm first: there is no undo, and getting the TV back
      // means walking to it for a new code.
      const forget = document.createElement('button');
      forget.type = 'button';
      forget.className = 'receiver-forget';
      forget.textContent = 'Forget';
      forget.title = 'Revoke this television\u2019s credential. It will have to be paired again.';
      forget.addEventListener('click', async () => {
        if (!window.confirm('Forget ' + r.name + '? It will need a new pairing code.')) return;
        await soda.receiver.forget(r.id);
        await refreshReceiverState(false);
        renderHomeDevices(); renderReceivers();
      });
      row.appendChild(left); row.appendChild(forget);
      list.appendChild(row);
    });
  }

  pair.classList.toggle('hidden', !pending);
  if (pending) {
    const n = document.getElementById('home-pair-name');
    if (n) n.textContent = pending.name || 'Spritz Receiver';
    // Focus the field when the request appears, once. Every receiver event re-renders this block, and pulling
    // focus back each time would fight a person who has clicked elsewhere. A field that could not take focus
    // (the home screen hidden behind the player) gets another try on the next render.
    const input = document.getElementById('home-code');
    const key = pending.receiverId || pending.name || 'pending';
    if (input && homePairFocusedFor !== key && typeof input.focus === 'function') {
      input.focus();
      if (document.activeElement === input) homePairFocusedFor = key;
    }
  } else homePairFocusedFor = null;
}

function fmtTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(x).padStart(2, '0');
}

async function initReceivers() {
  if (!window.soda || !soda.receiver) return;
  soda.receiver.onEvent((ev) => {
    if (!ev) return;
    if (ev.type === 'targets') {
      // The cast menu depends on receivers only for its "No video receivers found" row, and a 'targets' event comes
      // with every state report from a playing TV; rebuilding the menu each time replaced the row under the pointer.
      const hadTargets = receiverTargets.length > 0;
      ++receiverTargetRevision; receiverTargets = ev.targets || []; renderReceivers(); renderHomeDevices();
      if (typeof renderCastMenu === 'function' && hadTargets !== (receiverTargets.length > 0)) renderCastMenu();
      refreshCast(); if (typeof syncReceiverPlayback === 'function') syncReceiverPlayback();
    }
    else if (ev.type === 'track-load' && activeReceiver && activeReceiver.id === ev.receiverId && activeReceiver.mediaId === ev.previousMediaId) {
      activeReceiver.mediaId = ev.mediaId; activeReceiver.trackSignature = null; tellTvNext();
      sendEpisodeList(activeReceiver, ev.mediaId); // the TV shows Episodes only for the film its list came with
    } else if (ev.type === 'track-pending' && activeReceiver && activeReceiver.id === ev.receiverId && ev.pending) toast('Preparing audio track…', 2500, 'info');
    else if (ev.type === 'track-error' && !leftBehind(ev.receiverId) && filmIsOpen()) toast(ev.why || 'Track selection failed', 3500, 'error');
    else if (ev.type === 'moving') castLoadFailed('moving');
    else if (ev.type === 'closed') receiverClosed(ev.receiverId, ev.lost, ev.mediaId);
    else if (ev.type === 'stopped') receiverStopped(ev.receiverId, ev.mediaId);
    else if (ev.type === 'upnext') tvUpNextChoice(ev);
    else if (ev.type === 'episode') tvEpisode(ev);
    else if (ev.type === 'episodes') tvEpisodePick(ev);
    else if (ev.type === 'activity') tvRemoteActivity(ev);
    else if (ev.type === 'away') tvAway(ev);
    else if (ev.type === 'carryon') carryOnFromTv(ev);
    else if (ev.type === 'cancel') tvCancel(ev);
    else if (ev.type === 'subtitle-choice' && engine === 'receiver' && activeReceiver && activeReceiver.id === ev.receiverId) noteReceiverSubtitleChoice(ev.lang);
    else if (ev.type === 'audio-choice' && engine === 'receiver' && activeReceiver && activeReceiver.id === ev.receiverId) noteReceiverAudioChoice(ev.lang);
    else if (ev.type === 'pairing') { ++receiverPairingRevision; receiverPending = ev.pending || []; renderReceivers(); renderHomeDevices(); refreshCast(); }
    else if (ev.type === 'position') {
      if (!ev.position || !Number.isFinite(ev.position.currentTime) || ev.position.currentTime < 0) return;
      const t = receiverTargets.find((r) => r.id === ev.position.receiverId);
      if (t && t.playback && ((ev.position.mediaId != null && ev.position.mediaId !== t.playback.mediaId) ||
          (ev.position.epoch != null && ev.position.epoch !== t.playback.epoch))) return;
      if (t && t.playback) { ++receiverTargetRevision; t.playback.currentTime = ev.position.currentTime;
        if (typeof ev.position.paused === 'boolean') t.playback.paused = ev.position.paused;
        renderReceivers(); if (typeof syncReceiverPlayback === 'function') syncReceiverPlayback(); }
    } else if (ev.type === 'error' && ev.error && ev.error.fatal && !leftBehind(ev.error.receiverId)) {
      const target = receiverTargets.find((r) => r.id === ev.error.receiverId), playback = target && target.playback;
      if (playback && playback.mediaId != null && ev.error.mediaId != null && playback.mediaId !== ev.error.mediaId) return;
      if (playback && playback.epoch != null && ev.error.epoch != null && playback.epoch !== ev.error.epoch) return;
      // This film's cast ends on the Mac with a card that says so; anything else gets the toast as before.
      if (!(typeof receiverPlaybackFailed === 'function' && receiverPlaybackFailed(ev.error)) && filmIsOpen()) toast('Receiver playback error: ' + (ev.error.message || ev.error.code || 'unknown'), 4000, 'error');
    }
  });
  wirePairForm('receiver-pair-go', 'receiver-code', 'receiver-pair-error');
  wirePairForm('home-pair-go', 'home-code', 'home-pair-error');
  try {
    await refreshReceiverState();
    renderReceivers();
    renderHomeDevices();
  } catch (e) { /* the receiver service may not be up yet; events will fill it in */ }
}

// One pairing form, used from both the home screen and the cast menu. Written once so the two
// cannot drift into behaving differently.
function wirePairForm(goId, inputId, errId) {
  const go = document.getElementById(goId); // an older layout had a button; the field now submits itself
  const input = document.getElementById(inputId);
  const err = document.getElementById(errId);
  const submit = async () => {
    if (!input) return;
    // Read and clear BEFORE the await. Assigning input.value after it would race a viewer who has
    // started typing the next code, and eslint is right to refuse it.
    const code = input.value.trim();
    if (code.length !== 4) return;
    input.value = '';
    const res = await soda.receiver.pair(code);
    if (res && res.ok) {
      if (err) err.classList.add('hidden');
      await refreshReceiverState();
      renderReceivers();
      renderHomeDevices();
      toast('Paired', 2000, 'success');
    } else if (err) {
      // Codes expire and repeated wrong guesses use one up on purpose, so the honest advice is
      // to look at the television again.
      err.textContent = !(res && res.spent) ? 'Code didn\u2019t match. Check the TV for the current one.'
        : res.newCode ? 'Too many tries. Your TV now shows a new code.' : 'Too many tries. Choose Get a new code on the TV.';
      err.classList.remove('hidden');
    }
  };
  if (go) go.addEventListener('click', submit);
  if (input) {
    // Digits only, and the fourth one sends it: there is nothing else to press.
    input.addEventListener('input', () => {
      const digits = input.value.replace(/\D/g, '').slice(0, 4);
      if (digits !== input.value) input.value = digits;
      if (err) err.classList.add('hidden');
      if (digits.length === 4) submit();
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  }
}

function renderCastMenu() {
  // Keep the static AirPlay row (the native picker overlays it); rebuild only the device rows.
  castList.querySelectorAll('li.cast-dev, li.cast-empty').forEach((n) => n.remove());
  allDevices().forEach((d) => {
    const li = document.createElement('li'); li.className = 'cast-dev' + (d.failed ? ' failed' : '');
    const ic = document.createElement('span'); ic.className = 'cast-ic';
    ic.innerHTML = SpritzCastIcons.rowIcon(d.kind, d.failed ? 'failed' : ''); // route badge; struck if it failed last time
    li.appendChild(ic);
    const nm = document.createElement('div'); nm.className = 'cast-name'; nm.textContent = d.name;
    const dt = document.createElement('div'); dt.className = 'cast-detail'; dt.textContent = d.detail;
    li.appendChild(nm); li.appendChild(dt);
    if (d.tooltip) li.title = d.tooltip;
    li.addEventListener('click', () => {
      closeMenus(); leaveReceiverForCast(); showSpinner(); armCastWatchdog(d.name);
      if (d.kind === 'dlna') { armCastWatchdog(d.name, DLNA_WATCHDOG_MS); loadOverDlna(d.ref); return; }
      lastCastAttempt = { name: d.name, host: d.host, hasDlna: !!dlnaRefForHost(d.host) };
      // Auto-prefer DLNA for a 4K LOCAL file when the SAME TV also exposes DLNA: the native route
      // plays it at full 4K/HDR/Dolby-Vision with no Mac-side transcode, where Chromecast downscales.
      // Not when it has just been sent that way: then Google Cast is meant (triedOverDlna).
      const dref = dlnaRefForHost(d.host);
      if (dref && is4kSource() && currentLocalPath && !triedOverDlna(d.host)) {
        toast('4K: using DLNA for full quality. To use Google Cast anyway, pick it again.', 5000, 'info');
        armCastWatchdog(d.name, DLNA_WATCHDOG_MS);
        loadOverDlna(dref);
      } else soda.cast.load(d.ref);
    });
    castList.appendChild(li);
  });
  // A listed Spritz Receiver is a receiver. Counting only Cast and DLNA routes put "No video receivers found"
  // straight under a TV that said "ready" (rc.19 audit #6).
  const nothingListed = !allDevices().length && !receiverTargets.length;
  if (nothingListed) {
    const li = document.createElement('li'); li.className = 'cast-empty';
    const searching = castDiscovery.phase === 'searching' || dlnaDiscovery.phase === 'searching';
    const ic = document.createElement('span'); ic.className = 'cast-ic';
    ic.innerHTML = SpritzCastIcons.svg(searching ? 'device-searching' : 'device-none'); // dots while searching, a magnifier when done
    li.textContent = searching ? 'Searching for TVs…' : 'No video receivers found';
    li.prepend(ic);
    castList.appendChild(li);
  }
  // The per-protocol discovery lines and Retry are for when a TV is missing. With nothing listed they are the
  // whole story and stay in view; once something is listed they fold behind "Don't see your TV?". Close it only
  // on the way from nothing to something, so a re-render does not shut a disclosure the person opened.
  const help = document.getElementById('cast-help');
  if (help) {
    if (nothingListed) help.open = true;
    else if (help.classList.contains('nothing-listed')) help.open = false;
    help.classList.toggle('nothing-listed', nothingListed);
  }
  if (pickerShown) requestAnimationFrame(placePicker); // keep the picker over the AirPlay row after a rebuild
}
// A line under each track menu saying who changes the choice (this Mac or the TV), what a change costs,
// and what a torrent that is still downloading cannot do. The wording is in route-hints.js. DLNA hands the
// TV the original file, so there the Mac's own list is hidden and the note is all there is — hiding the
// buttons instead read as "this film has no other tracks".
function applyRouteHints() {
  const notes = SpritzRouteHints.trackNotes({ engine, torrent: torrentActive });
  [[menuAudio, btnAudio, notes.audio], [menuSubs, btnSubs, notes.subs]].forEach(([menu, btn, note]) => {
    const el = menu.querySelector('.menu-note');
    if (!el) return;
    el.textContent = note ? note.text : '';
    el.classList.toggle('hidden', !note);
    menu.classList.toggle('note-only', !!(note && note.only));
    if (note && note.only) btn.classList.remove('hidden'); // the button is how the person finds the note
  });
}
function enterChromecast(eng, name) {
  castStarted();
  setPlaybackEngine(eng); document.body.classList.add('casting'); setCastRoute(eng === 'dlna' ? 'dlna' : 'cast');
  castOverlay.querySelector('.cast-text').textContent = 'Casting to ' + (name || 'TV');
  setStopControl(eng); // DLNA/Chromecast — not AirPlay (the button text is otherwise stale)
  castOverlay.classList.remove('hidden'); hideSpinner();
  pickerShown = false; soda.airplay.hideButton(); closeMenus(); refreshCast(); // the Cast button stays, showing the route
  btnAudio.classList.add('hidden'); btnSubs.classList.add('hidden'); // until the receiver reports tracks
  applyRouteHints();
  showIcon('pause'); st.paused = false; seek.disabled = false;
  controls.classList.remove('idle'); document.body.style.cursor = 'default';
  // HLS-embedded audio/subtitle renditions can surface late and asymmetrically on the receiver →
  // poll on a ladder and keep re-polling on status events for a bounded window (see cast onEvent).
  if (eng === 'chromecast') {
    castPollUntil = Date.now() + 12000;
    const owner = subtitleOwner();
    [0, 800, 1800, 3500, 6000, 9000].forEach((ms) => setTimeout(() => {
      if (engine === 'chromecast' && ownsSubtitle(owner)) populateCastTracks();
    }, ms));
  }
}
let castPollUntil = 0;
// Single-MKV Chromecast transport: the receiver only sees the ONE muxed audio track, so the
// language menu comes from the SOURCE's track list (sent in the 'started' event) and switching
// re-casts a fresh stream. Subtitles still come from the receiver (sideloaded WebVTT TEXT tracks).
let castSrcAudio = [], castSrcAudioActive = 0, castIsMkv = false;
// Sideloaded subtitle tracks (id + name) sent by main for the MKV transport. The LG receiver doesn't
// reliably ECHO sideloaded TEXT tracks back in its status, so we drive the menu from this known list
// and toggle by the deterministic trackId; castSrcSubActive (-1 = off) tracks the local selection.
let castSrcSubs = [], castSrcSubActive = -1, castBurnActive = null;
// Build the audio/subtitle menus from the Chromecast receiver's reported tracks,
// wired to soda.cast.select* (Chromecast EDIT_TRACKS_INFO uses absolute trackIds).
let castTrackRequest = 0;
async function populateCastTracks() {
  if (engine !== 'chromecast') return;
  const request = ++castTrackRequest;
  const owner = subtitleOwner();
  let t = null; try { t = await soda.cast.mediaTracks(); } catch (e) {}
  if (request !== castTrackRequest || !ownsSubtitle(owner) || engine !== 'chromecast') return;
  const ownsMenu = () => engine === 'chromecast' && ownsSubtitle(owner) && request === castTrackRequest;
  const refreshOwned = () => { if (ownsMenu()) populateCastTracks(); };
  const audio = (t && t.audio) || [], subs = (t && t.subs) || [];
  audioList.innerHTML = '';
  if (castIsMkv && castSrcAudio.length) {
    // language menu = source tracks; selecting re-casts at the current position (main: cast:setSourceAudio)
    castSrcAudio.forEach((o, i) => {
      const li = document.createElement('li');
      li.textContent = o.name || ('Audio ' + (i + 1));
      li.classList.toggle('active', i === castSrcAudioActive);
      li.addEventListener('click', () => { if (!ownsMenu()) return; castSrcAudioActive = i; soda.cast.selectSourceAudio(i); closeMenus(); showSpinner(); });
      audioList.appendChild(li);
    });
    btnAudio.classList.toggle('hidden', castSrcAudio.length < 2);
  } else {
  audio.forEach((o) => {
    const li = document.createElement('li');
    li.textContent = o.name;
    li.classList.toggle('active', !!o.selected);
    li.addEventListener('click', () => { if (!ownsMenu()) return; soda.cast.selectAudio(o.id); closeMenus(); setTimeout(refreshOwned, 500); });
    audioList.appendChild(li);
  });
  btnAudio.classList.toggle('hidden', audio.length < 2);
  }
  // Subtitles. For the MKV transport drive the menu from the KNOWN sideloaded list (the receiver may
  // not echo the TEXT tracks) and track selection locally; otherwise use the receiver-reported subs.
  subList.querySelectorAll('li[data-track], li.cast-subsync').forEach((n) => n.remove());
  const mkvSubs = castIsMkv && castSrcSubs.length;
  const subItems = mkvSubs ? castSrcSubs : subs;
  const offLi = subList.querySelector('li[data-sid="off"]');
  offLi.classList.toggle('active', mkvSubs ? (castSrcSubActive < 0) : !subs.some((o) => o.selected));
  offLi.onclick = () => {
    if (!ownsMenu()) return;
    closeMenus();
    if (mkvSubs) {
      castSrcSubActive = -1;
      if (castBurnActive != null) { soda.cast.selectBurnSub(-1); showSpinner(); } // un-burn = re-cast
      else { soda.cast.selectSubtitle(-1); setTimeout(refreshOwned, 200); }
    } else { soda.cast.selectSubtitle(-1); setTimeout(refreshOwned, 200); }
  };
  subItems.forEach((o, i) => {
    const li = document.createElement('li');
    li.dataset.track = o.id != null ? o.id : ('b' + o.subIdx);
    li.textContent = o.name + (o.burn ? '  ·  burn-in' : ''); // bitmap subs are composited onto the video
    li.classList.toggle('active', mkvSubs ? (i === castSrcSubActive) : !!o.selected);
    li.addEventListener('click', () => {
      if (!ownsMenu()) return;
      closeMenus();
      if (mkvSubs) {
        castSrcSubActive = i;
        if (o.burn) { soda.cast.selectBurnSub(o.subIdx); showSpinner(); } // bitmap → burn-in re-cast (~2s)
        else { soda.cast.selectSubtitle(o.id); setTimeout(refreshOwned, 200); } // text → instant toggle (main un-burns if needed)
      } else { soda.cast.selectSubtitle(o.id); setTimeout(refreshOwned, 200); }
    });
    subList.appendChild(li);
  });
  // MKV cast: subtitle sync nudge (re-casts with the sideloaded VTT cues shifted). Only meaningful when
  // an active TEXT sub is showing — burn-in subs are baked into the frames and can't be re-timed live.
  if (mkvSubs && castSrcSubActive >= 0 && castSrcSubs[castSrcSubActive] && !castSrcSubs[castSrcSubActive].burn) {
    [['Subtitles earlier  −0.5s', -0.5], ['Subtitles later  +0.5s', 0.5]].forEach(([label, d]) => {
      const li = document.createElement('li'); li.className = 'cast-subsync';
      li.textContent = label;
      li.addEventListener('click', () => { if (!ownsMenu()) return; closeMenus(); showSpinner(); soda.cast.setSubDelay(d); });
      subList.appendChild(li);
    });
  }
  btnSubs.classList.toggle('hidden', subItems.length === 0);
}
// A cast that finished ends on Replay with the clock at the end, as a film that ends here does. An idle Cast
// receiver's last status says 0, which stayed on the clock (rc.19 hardware pass: 0:00 / 0:45).
function paintEndClock() {
  const d = lastRemoteDur > 0 ? lastRemoteDur : 0;
  if (!(d > 0)) return;
  seek.max = d; seek.value = d; paint(seek, 100);
  curEl.textContent = totEl.textContent = toPlayerTime(d);
}
function exitChromecast() {
  if (engine !== 'chromecast' && engine !== 'dlna') return;
  applyRouteHints(); toastOver('cast');
  setPlaybackEngine('mpv'); document.body.classList.remove('casting'); castOverlay.classList.add('hidden');
  castOverlay.querySelector('.cast-text').textContent = 'Playing on AirPlay'; // restore default label
  refreshAir();
}
castBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const willOpen = menuCast.classList.contains('hidden');
  closeMenus();
  if (willOpen) { renderCastMenu(); menuCast.classList.remove('hidden'); showPicker(true); } // overlay the native AirPlay picker on its row
});
soda.cast.onEvent((ev) => {
  switch (ev.type) {
    case 'discovery': castDiscovery = ev.state; renderDiscoveryStatus(); renderCastMenu(); break;
    case 'devices': castDevices = ev.devices || []; renderCastMenu(); refreshCast(); break;
    case 'index-wait': holdCastWatchdog(!!ev.waiting); break; // main is fetching a torrent MP4's index, not talking to the TV
    case 'started':
      castHost = ev.host || castHost; // remember the TV so a finished item can auto-advance to it
      if (ev.host) delete castFailures[ev.host];   // it connected: stop treating it as broken
      castSrcAudio = ev.audioTracks || []; castSrcAudioActive = ev.audioActive || 0; castIsMkv = !!ev.isMkv;
      castSrcSubs = ev.subTracks || [];
      castBurnActive = (ev.burnActive != null) ? ev.burnActive : null;
      // Active subtitle: a burned-in bitmap sub matches burnActive; a fresh cast starts OFF; a re-cast
      // with no burn keeps the locally-tracked text selection.
      if (castBurnActive != null) { const bi = castSrcSubs.findIndex((s) => s.burn && s.subIdx === castBurnActive); castSrcSubActive = bi >= 0 ? bi : -1; }
      else if (engine !== 'chromecast') castSrcSubActive = -1;
      // A re-cast (seek / audio / burn-in change) re-fires 'started' while already chromecast → just
      // refresh the menus + drop the spinner, don't re-run the whole enter-cast sequence (no flicker).
      // The fresh receiver session loads with subtitles OFF, but the menu still tracks the prior
      // selection — re-apply the active text sub so it doesn't silently vanish on the TV after a
      // seek/audio change. (Burn-in subs are re-composited by main's recast; only re-select text tracks.)
      if (engine === 'chromecast') {
        hideSpinner(); populateCastTracks();
        if (castIsMkv && castSrcSubActive >= 0) {
          const s = castSrcSubs[castSrcSubActive];
          if (s && !s.burn && s.id != null) soda.cast.selectSubtitle(s.id);
        }
      }
      else enterChromecast('chromecast', (castDevices.find((d) => d.host === ev.host) || {}).name);
      break;
    case 'stopped': if (engine === 'chromecast') handBack(false); exitChromecast(); break;
    case 'ended': // the TV finished the film. Main already tore the session down, so exitChromecast first.
      // As DLNA (F3 part A, rc.19): Up Next on the Mac, and the next item is re-cast to the same host only if it
      // is taken (the 'castable' handler consumes castAdvanceHost). Nothing next, or Cancel → Replay.
      if (engine === 'chromecast') {
        const host = castHost;
        exitChromecast();
        paintEndClock();
        tvAdvance = host ? () => { castAdvanceHost = host; } : null;
        onEnded(true);
      }
      break;
    case 'status':
      // Re-poll for a bounded window (not just while BOTH buttons hidden) so a late audio OR
      // subtitle group that arrives after the other is still picked up.
      if (engine === 'chromecast') { updateRemoteTime(ev.cur, ev.dur); if (Date.now() < castPollUntil) populateCastTracks(); }
      break;
    case 'error':
      console.warn('[cast]', ev.message);
      hideSpinner(); // a connect-timeout error fires before 'started' → spinner would hang
      if (engine === 'chromecast') { handBack(false); exitChromecast(); }
      else if (ev.reloaded) castLoadFailed(); else staysHere();
      if (SpritzCastRoutes.isConnectFailure(ev.message) && lastCastAttempt) {
        // Say what to try instead, and remember it so the menu stops offering this route first.
        castFailures[lastCastAttempt.host] = Date.now();
        renderCastMenu();
        toast(SpritzCastRoutes.failureNote(ev.message, lastCastAttempt), 7000, 'warning');
      } else toast('Cast: ' + ev.message, 2600, 'error');
      flashCastError();
      break;
  }
});
soda.dlna.onEvent((ev) => {
  switch (ev.type) {
    case 'discovery': dlnaDiscovery = ev.state; renderDiscoveryStatus(); renderCastMenu(); break;
    case 'devices': dlnaDevices = ev.devices || []; renderCastMenu(); refreshCast(); break;
    case 'started':
      dlnaRef = ev.location;
      enterChromecast('dlna', (dlnaDevices.find((d) => d.location === ev.location) || {}).name);
      // DLNA serves the ORIGINAL file untouched → the TV decodes it natively (full quality) and
      // exposes its OWN on-screen audio-language & subtitle menus (incl. bitmap/PGS subs). Point the
      // user there instead of the in-app track menu, which only drives the local/AirPlay/Cast engines.
      toast(ev.withSub
        ? 'DLNA: original quality + your subtitle sent — enable it in the TV’s subtitle menu'
        : 'DLNA: playing original quality — switch audio/subtitles from your TV’s own menu', 4600, 'info', 'cast');
      break;
    case 'stopped': if (engine === 'dlna') handBack(false); exitChromecast(); break;
    case 'ended': // the TV finished the film (main tells this from a Stop by the last position): same as Cast
      if (engine !== 'dlna') break;
      exitChromecast(); // main has already left DLNA; Up Next shows here, and the TV gets the next item if it is taken
      paintEndClock();
      tvAdvance = ev.location ? () => { dlnaAdvanceRef = ev.location; } : null;
      onEnded(true);
      break;
    case 'status': if (engine === 'dlna') updateRemoteTime(ev.cur, ev.dur); break;
    case 'error':
      console.warn('[dlna]', ev.message);
      hideSpinner(); // resolve/remux failure fires before 'started' → spinner would hang
      if (engine === 'dlna') { handBack(false); exitChromecast(); }
      else if (ev.reloaded) castLoadFailed(); else staysHere();
      toast('DLNA: ' + ev.message, 2600, 'error'); flashCastError();
      break;
  }
});
window.addEventListener('resize', repositionPicker);

// ---- hand-back: a film coming back from a TV stays paused here, and says why ----
// Decided 2026-12-06 (C23). Main reloads it with pause=yes at the TV's position; file-loaded assumes a
// load plays, so handBackAfterLoad puts the paused state back once the reload lands.
const handBackEl = $('#handback'), handBackText = $('#handback-text'), handBackIc = $('#handback-ic');
let handBackNote = null; // { source, at, byUser, loaded }
// The TV's place as main will use it for the reload: the last NON-ZERO report (main keeps p.cur || lastAvTime).
// A TV that stops sends one last report of 0, measured on the LG over DLNA; the note must not say 0:00.
let lastRemoteAt = 0;
let tvAsked = null; // where a TV was last sent, until it gets there: { at, from: its place then, when }
// Has the TV got there? It may land a little to one side, and until then it reports the old place, standing still or
// playing on.
function tvArrived(cur) {
  const { at, from, when } = tvAsked, old = Math.max(from - cur, cur - from - (Date.now() - when) / 1000, 0);
  return Math.abs(cur - at) < 1.5 || Math.abs(cur - at) < old;
}
function noteRemoteTime(cur) { if (cur > 0) { lastRemoteAt = cur; if (tvAsked && tvArrived(cur)) tvAsked = null; } }
// A new cast must not inherit the previous film's place, nor an ended state: starting a cast stops mpv, and that
// stop's end-file can land before the engine switches (then showEnded() marks the film ended), which made a
// mid-film Stop read as a film that had finished on the TV — Replay, no note (regression from #68, LG 2026-12-08).
// Nor does the note about the last cast stay up over the next one.
function castStarted() { lastRemoteAt = 0; tvAsked = null; st.ended = false; clearHandBack(); soda.power.block(); } // a cast from Replay: showEnded let it go
// A Chromecast/DLNA cast whose first LOAD failed: main had already stopped mpv and reloads it paused, but the window
// never switched engines ('started' never came), so no hand-back ran and file-loaded showed Pause over a paused film.
// The film never reached the TV, so its place is where it was here, not a previous cast's; and the stop that handed
// it over may have marked it ended, which would bring it back as Replay.
// Switching casts (Chromecast -> DLNA, AirPlay -> Chromecast, …) and the new one failing: main tore the old cast
// down and reloaded the film here, but the window is still on the old engine and its overlay — the new channel's
// handler only handed back on its own engine. Hand back from the old one: its TV's last report is where main reloads.
// 'moving': main ended it for a Spritz TV that has just been picked (letGoOfCast), and the film waits here for that one.
function castLoadFailed(lost) {
  if (engine === 'chromecast' || engine === 'dlna') { handBack(false); exitChromecast(); return; }
  if (engine === 'airplay') { handBack(false); exitCasting(); return; }
  castStarted(); noteRemoteTime(st.currentTime); handBack(false, true, lost);
}
// The screen it waited here for ('moving') cannot take it: it stays, and says so. Played on here meanwhile, it no longer waits.
function staysHere() { if (handBackNote && handBackNote.moving) restoreReceiverPosition(st.currentTime, false); }
function handBack(byUser, reloads = true, lost = false) { // reloads: main reloads the film (every cast type but Spritz Receiver)
  // A film that already finished on the TV (Replay here, the TV holding the last frame) comes back finished:
  // Replay, no note. It was coming back paused at its last second with a Play button that only ran into the end (F10a).
  // The TV went quiet because something else is being opened here (Next, a playlist row, a dropped file): that film loads
  // playing. Taken for the TV stopping it, it played on under "The TV stopped. Paused here" and could not be paused.
  if (reloads && !lost && typeof filmOpening !== 'undefined' && filmOpening && !resumeReady) { clearHandBack(); st.paused = false; showIcon('pause'); return; }
  const finished = !!st.ended;
  handBackNote = { source: sourceIntent, at: lastRemoteAt, byUser: !!byUser, loaded: !reloads, finished, lost: lost === true, failed: lost === 'failed', away: lost === 'away', moving: lost === 'moving' };
  if (finished) { if (!reloads) { clearHandBack(); showEnded(); } return; }
  showHandBack();
}
function showHandBack() {
  const n = handBackNote;
  st.paused = true; showIcon('play');
  try { soda.player.playbackActive(false); } catch (e) {}
  if (n.moving) return; // it waits here for another screen: there is something to say only if that one cannot take it
  handBackText.textContent = (n.byUser ? SpritzPlatformWords.say('Back on this Mac. ') : n.lost ? 'Lost contact with the TV. ' : n.failed ? "The TV couldn't play it. " : n.away ? 'The TV left Spritz. ' : 'The TV stopped. ') + 'Paused here at ' + toPlayerTime(n.at) + '.';
  // Chosen (a laptop, arrow home) and unexpected (the TV with a stop badge) look different, not just read different.
  if (handBackIc) handBackIc.innerHTML = SpritzCastIcons.svg(n.byUser ? 'return-mac' : 'device-stopped');
  handBackEl.classList.remove('hidden');
}
function handBackAfterLoad() {
  if (!handBackNote) return;
  if (handBackNote.source !== sourceIntent) { clearHandBack(); return; } // something else was opened
  if (handBackNote.finished) { clearHandBack(); showEnded(); return; }
  handBackNote.loaded = true; handBackNote.awaitTime = true; showHandBack();
}
// The first real position after the reload is where the Mac actually is. The TV's last report can run a few
// seconds ahead of it: over AirPlay, AVPlayer keeps ticking off-route until the drop is noticed (measured 3:04
// in the note against a 3:00 reload on the LG), and main rightly ignores those ticks for the reload.
function handBackTime(t) {
  const n = handBackNote;
  if (!n || !n.loaded || !n.awaitTime || !(t > 0)) return;
  n.awaitTime = false; n.at = t; showHandBack();
}
function handBackPlayed() { if (handBackNote && handBackNote.loaded) clearHandBack(); } // a "playing" from before the reload doesn't count
function clearHandBack() { handBackNote = null; handBackEl.classList.add('hidden'); }
$('#handback-play').addEventListener('click', () => { if (st.paused) playpause.click(); });
// ---- end hand-back

// ---- manual window drag (mousedown on the top strip or welcome screen → IPC move) ----
const dragbar = $('#dragbar');
let dragAnchor = null;
function startWinDrag(e) {
  if (e.button !== 0) return;
  dragAnchor = { x: e.screenX, y: e.screenY };
  soda.window.beginDrag();
}
dragbar.addEventListener('mousedown', startWinDrag);
home.addEventListener('mousedown', (e) => { if (!e.target.closest('button') && !e.target.closest('.btn') && !e.target.closest('#winctl')) startWinDrag(e); });

// ---- custom window controls (close / minimize / fullscreen) ----
$('#wc-close').addEventListener('click', (e) => { e.stopPropagation(); soda.window.close(); });
$('#wc-min').addEventListener('click', (e) => { e.stopPropagation(); soda.window.minimize(); });
$('#wc-full').addEventListener('click', (e) => { e.stopPropagation(); soda.fullscreen.toggle(); });
// don't let a click on the controls start a window drag
$('#winctl').addEventListener('mousedown', (e) => { e.stopPropagation(); e.preventDefault(); }); // the focus stays where it is, such as in the address field
window.addEventListener('mousemove', (e) => { if (dragAnchor) soda.window.dragTo(e.screenX - dragAnchor.x, e.screenY - dragAnchor.y); });
window.addEventListener('mouseup', () => { dragAnchor = null; });

// ---- Windows ----
// What the page does on Windows only. On the Mac, and in a window that is not told where it runs, none of it happens:
// paintWindowButtons() returns at once and setUpWindows() is never called.
// Windows draws no title bar and no menu bar for this window, so its buttons there are the page's own: the menu,
// minimize, maximize, close (#wc-menu and #wc-max are in the markup, not shown on the Mac; player.css draws them all
// under body.win). The middle one is named for what it will do.
let winMaximized = false;
function paintWindowButtons() {
  if (PLATFORM !== 'win32') return;
  const label = st.fs ? 'Exit Full Screen' : winMaximized ? 'Restore Down' : 'Maximize', b = $('#wc-max');
  b.title = label; b.setAttribute('aria-label', label);
  document.body.classList.toggle('maximized', winMaximized);
}
function setUpWindows() {
  document.body.classList.add('win'); // every Windows rule in player.css hangs on this
  st.hwdec = 'auto-safe'; // what the Windows player starts with, until mpv says what it chose (hwdec-current)

  // AirPlay is Apple's (AVFoundation) and Windows has none. Its row stays in the markup, out of sight and out of the
  // Tab order; showPicker() places no picker. The menu then lists what discovery finds, or says that it found nothing.
  airRow.classList.add('hidden');

  // What the markup says for the Mac, said for Windows: its texts, and the names read out for its controls.
  const say = SpritzPlatformWords.say;
  for (const el of document.querySelectorAll('body *')) {
    for (const name of ['title', 'aria-label']) { const v = el.getAttribute(name); if (v && say(v) !== v) el.setAttribute(name, say(v)); }
    if (!el.querySelector('*')) { const t = el.textContent.trim(); if (t && say(t) !== t) el.textContent = say(t); }
  }

  // The window's buttons. The Mac's third one is full screen, which Windows keeps on the control bar and on F11, so it
  // goes; the others are put in the order they are read in, which is then the order Tab takes them in.
  const winctl = $('#winctl'), wcMax = $('#wc-max'), wcMenu = $('#wc-menu');
  $('#wc-full').remove();
  winctl.prepend(wcMenu); winctl.append(wcMax, $('#wc-close'));
  // In full screen there is nothing to maximize: the middle button leaves it.
  const maximizeOrLeave = () => { if (st.fs) soda.fullscreen.toggle(); else soda.window.toggleMaximize(); };
  wcMax.addEventListener('click', (e) => { e.stopPropagation(); maximizeOrLeave(); });
  // The application menu, which has no bar to open from: the one place its commands and their keys can be read, and the
  // only way to those without a key (Help, the logs, Check for Updates).
  wcMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    const r = wcMenu.getBoundingClientRect();
    soda.window.showMenu(Math.round(r.left), Math.round(r.bottom)); // it opens under the button
  });
  soda.window.onMaximized((on) => { winMaximized = !!on; paintWindowButtons(); });
  paintWindowButtons();

  // A double click where the window is dragged from does what it does on a Windows title bar. On the strip over the
  // picture it must not also reach the picture's own double click, which is full screen.
  dragbar.addEventListener('dblclick', (e) => { e.stopPropagation(); maximizeOrLeave(); });
  home.addEventListener('dblclick', (e) => { if (!e.target.closest('button, .btn, a, input, [role="button"], #winctl')) maximizeOrLeave(); });
}
if (PLATFORM === 'win32') setUpWindows();

// ---- init ----
soda.player.onEvent(dispatch);
soda.onToast((m) => toast(m));
soda.onOpenSource((src) => routeSource(src)); // "open with Spritz" / magnet / CLI (also signals renderer-ready)
paint(volSlider, 100); updateVolIcon(); armIdle(); renderContinueWatching(); applySettings();
window.addEventListener('beforeunload', () => flushProgress()); // quitting keeps the exact place too
// Pre-warm device discovery at launch (AirPlay route detection is already always-on natively) so
// Chromecast/DLNA devices are already found by the time a file/torrent loads — the cast button
// then appears the instant the source becomes castable instead of waiting on a cold /24 sweep.
soda.cast.discover(); soda.dlna.discover(); castDiscovering = true;
// Spritz Receivers are not discovered from here: the television connects OUT to us, so the list is
// whatever has paired and is currently authenticated. This just subscribes and paints what arrives.
initReceivers();

// ---- Direction B cast icons: fill the static slots (data-icon) and the overlay's per-route glyphs from cast-icons.js.
// Every string is a constant from that file; nothing from a TV or a file reaches this markup.
function paintStaticIcons() {
  document.querySelectorAll('[data-icon]').forEach((el) => { el.innerHTML = SpritzCastIcons.svg(el.dataset.icon); });
  castOverlay.querySelectorAll('.cast-glyph').forEach((el) => {
    const g = el.dataset.glyph;
    el.innerHTML = g === 'finished' || g === 'error' ? SpritzCastIcons.overlayStateGlyph(g) : SpritzCastIcons.overlayGlyph(g);
  });
}
paintStaticIcons();
castIconsReady = true; paintCastButton();
