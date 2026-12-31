'use strict';

// The Mac <-> Receiver control protocol, as data.
//
// Deliberately NOT an RPC framework. It is a small set of JSON messages with a version, a session
// and a type, because the whole point of this channel is that a human can read a log of it and see
// what happened. Anything that needs a code generator to inspect would defeat that.
//
// Nothing here is webOS-specific, and that is a requirement rather than an accident: a Tizen or
// Android TV receiver must be able to implement the same conceptual interface. LG particulars
// (webOSTV.js, luna://, remote key codes) stay inside the TV application and never appear in a
// message. If a field can only be satisfied by one vendor, it does not belong in this file.
//
// Pure: no sockets, no I/O, no clock beyond what the caller passes. The hub owns transport.

const PROTOCOL_VERSION = 1;
// An app's version as it is said on the wire: 2.0.0-rc.22, 0.8.0. Short, and nothing a screen could not show as it is.
const VERSION_TEXT = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,31}$/;

// Mac -> TV. The Mac is authoritative for media preparation, so every one of these is an
// instruction about playback, never about how to obtain or decode the media.
const COMMANDS = ['hello', 'load', 'play', 'pause', 'seek', 'stop',
  // Pairing and authentication. Dotted names because they are a family rather than seven unrelated
  // verbs, and because a log line reading `pair.challenge` explains itself.
  'select-track', 'subtitles', 'pair.challenge', 'pair.accepted', 'pair.declined', 'auth.ok', 'auth.failed',
  // Up Next on the TV (2026-12-09): the Mac shows its countdown card there too. The same type comes back
  // from the TV carrying the viewer's answer, as select-track does.
  'upnext',
  // Torrent download progress while a torrent plays on the TV (2026-12-15): rate in bytes/s and how many peers
  // send. The TV says why it is waiting instead of only spinning. An older TV ignores it.
  'download',
  // "You stopped here" (2026-12-15): the last film this TV played and where it stopped, or nothing to offer.
  // "Continue watching" (2026-12-22): the same, followed by the other titles it played, each with an id.
  'lastwatched',
  // The picture of one of those other titles, by its id. Sent after the list, one by one. An older TV ignores it.
  'lastframe',
  // The big picture of one of those titles, for the home screen (2026-12-31): its id and a token, never an address.
  // The TV builds the address from the Mac it is connected to: /still/<token>.jpg (tv-stills.js). Sent after the
  // small pictures, to a TV app that knows it. An older TV ignores it.
  'laststill',
  // CH+ / CH− (2026-12-21): the episode the TV asked about, by name, or that there is none that way.
  'episode',
  // Episode picker (2026-12-21): the list of episodes beside the playing film, for the Episodes sheet.
  'episodes',
  // What became of the TV's request to play something (2026-12-21): being worked on, refused or failed, and why. The
  // film itself is the answer when it works. An older TV ignores it.
  'answer',
  // Next episode button (2026-12-22): from which second of the film the TV offers the next one, or that nothing
  // follows. Said in advance: the TV shows it by its own clock. An older TV ignores it.
  'nextbutton',
  // "Still here" (2026-12-30), every few seconds, with nothing in it. The Mac's WebSocket pings never reach the TV's
  // page, so a Mac that slept or dropped off the network looked connected until the film ran dry and the TV blamed the
  // film. A TV that has heard one takes 15 s of silence as the Mac having gone. An older TV ignores it.
  // Such a TV closes its line with code 4001, which the Mac takes for an outage and not for the TV app being quit.
  'alive'];

// TV -> Mac. These are OBSERVATIONS. The receiver reports what its own player did; it does not
// assert what Spritz should do next.
const EVENTS = ['hello', 'ready', 'loaded', 'state', 'position', 'error', 'capabilities',
  'tracks', 'select-track', 'pair.request', 'auth', 'upnext',
  // The TV remote was used (2026-12-15), at most every 30 s. It carries nothing: it only tells the Mac someone is
  // there, so "Still watching?" does not ask a viewer who has been using the TV remote all along. An older Mac logs
  // it as an unknown type and ignores it.
  'activity',
  // "You stopped here" (2026-12-15): the viewer chose Resume or Start over on the card. Only that word: the Mac
  // opens what it offered to this TV, so a TV can never name a file. An older Mac ignores it.
  // "Continue watching" (2026-12-22): also which title, by the id the Mac gave it, and Remove from list.
  'carryon',
  // Subtitle timing the viewer kept on the TV (2026-12-15), for the film it is playing. The Mac saves it where it
  // keeps its own subtitle delay. An older Mac ignores it.
  'subdelay',
  // CH+ / CH− (2026-12-21): which way (next / prev), and whether to play it (go) or only name it. The TV never names
  // a file: the Mac steps its own list. An older Mac ignores it.
  'episode',
  // Episode picker (2026-12-21): the viewer picked a row of the list the Mac sent (its index). An older Mac ignores it.
  'episodes',
  // The TV left Spritz (2026-12-21): Home, another input or app, or sleep hid the page (hidden: true), or it came
  // back (false). Sent at once, so the Mac need not wait for the socket to time out. An older Mac ignores it.
  'away',
  // Cancel (2026-12-21): the viewer gave up waiting for request `req`. An older Mac ignores it.
  'cancel'];

// What an UNAUTHENTICATED socket may say. Everything else is refused before it reaches a listener.
//
// This list is the security boundary, so it is defined here beside the protocol rather than inline
// in the hub: a reader deciding whether a new message type is safe pre-authentication should find
// the answer next to the message definitions, not buried in a socket handler.
//
// `hello` and the pairing exchange are the point. Liveness is deliberately NOT a message here: it runs
// on the WebSocket's own ping/pong control frames, which receiver-hub answers before any JSON is
// parsed, so an unpaired television sitting on the pairing screen is still detectable as present or
// gone without widening this list.
const PRE_AUTH_ALLOWED = ['hello', 'pair.request', 'auth'];

// Commands the hub must never send to a socket that has not authenticated. Media URLs are the ones
// that matter: they are the private thing this channel hands out.
const POST_AUTH_ONLY = ['select-track', 'subtitles', 'load', 'play', 'pause', 'seek', 'stop', 'upnext', 'download', 'lastwatched', 'lastframe', 'laststill', 'episode', 'episodes', 'answer', 'nextbutton', 'alive'];

// The playback states a receiver may report. Kept small on purpose — a receiver that invents its
// own vocabulary is a receiver the Mac cannot reason about generically.
//
// `stalled` is NOT in this list, and its absence is measured rather than stylistic: on this exact
// hardware the HTML5 `stalled` event fires at every segment transition while the clock keeps moving
// perfectly (see RECEIVER-ARCH.md, "`stalled` is noise here too" and "Corrections carried over").
// It is reported as telemetry on a `state` message's `flags`, never as a state, so that nothing
// downstream can mistake it for a playback failure.
const STATES = ['idle', 'loading', 'buffering', 'playing', 'paused', 'ended'];

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const validSubtitleId = id => typeof id === 'string' && /^(?:off|(?:source|sideload)-subtitle-(?:0|[1-9]\d?|1[01]\d|12[0-7])|(?:0|[1-9]\d?|1[01]\d|12[0-7])|external-subtitle-[a-f0-9]{12})$/.test(id);
const validSourceSubtitleId = id => typeof id === 'string' && (!id.startsWith('source-subtitle-') || validSubtitleId(id));
const validSubtitleMetadata = t => ['forced', 'sdh', 'default', 'prepare'].every(k => !has(t, k) || typeof t[k] === 'boolean') && (!has(t, 'format') || typeof t.format === 'string' && t.format.length <= 64);
const isFiniteNum = (n) => typeof n === 'number' && Number.isFinite(n);
const validSubtitleList = list => Array.isArray(list) && list.length <= 128 && list.every(s => s && typeof s.url === 'string' && /^https?:\/\//.test(s.url) && (!has(s, 'id') || validSubtitleId(s.id)) && validSubtitleMetadata(s));

// One envelope builder, so a field cannot be spelled two ways in two places.
//
// `t` is the SENDER's clock in epoch milliseconds. It is not used to synchronise anything — the two
// machines' clocks are not assumed to agree — but it makes a captured log orderable and shows how
// stale a reading was when it arrived, which is the whole question for a position report.
function envelope(type, sessionId, fields, now) {
  return Object.assign({
    v: PROTOCOL_VERSION,
    type: String(type),
    sid: sessionId == null ? null : String(sessionId),
    t: isFiniteNum(now) ? now : Date.now()
  }, fields || {});
}

// ---- Mac -> TV -------------------------------------------------------------------------------

// The Mac greets first, naming the protocol it speaks. A receiver that cannot speak this major
// version should say so in its own hello rather than failing silently.
// `nonce` is per-connection and single-use: it is what makes a captured proof worthless on the next
// socket.
const hello = (sessionId, { name, nonce, now } = {}) =>
  envelope('hello', sessionId, {
    role: 'controller', name: name || 'Spritz', nonce: nonce == null ? null : String(nonce)
  }, now);

// `url` is an HLS media or master playlist the Mac is already serving. The receiver is not told how
// it was produced, and must not care: local file, remux, or a torrent still downloading are all the
// same instruction here. That indifference is what lets the torrent-priority work land later without
// touching the receiver.
//
// `autoplay` is EXPLICIT. Leaving it implicit is how two receivers end up with different behaviour
// and a bug that only reproduces on one of them.
//
// `epoch` names the TRANSPORT — which ffmpeg-owned HLS representation of the film this URL is. A far
// seek can replace it while the film (mediaId) stays the same; the receiver echoes it back beside
// mediaId so that receiver-session.shouldLoad() can tell "same film, older transport" from "same
// film, same transport". See transport-epoch.js. Null when the URL is not epoch-backed.
const load = (sessionId, { mediaId, epoch, url, title, startSec, autoplay, subtitles, audioCatalog, subtitleTrackId, timelineOrigin, sourceDuration, picture, subDelay, req, now } = {}) =>
  envelope('load', sessionId, {
    mediaId: mediaId == null ? null : String(mediaId),
    epoch: epoch == null ? null : String(epoch),
    url: String(url || ''),
    title: title == null ? null : String(title),
    startSec: isFiniteNum(startSec) ? startSec : 0,
    autoplay: autoplay !== false,
    ...(timelineOrigin !== undefined ? { timelineOrigin, sourceDuration } : {}),
    ...(Array.isArray(subtitles) && subtitles.length ? { subtitles: subtitles.slice() } : {}),
    ...(Array.isArray(audioCatalog) ? { audioCatalog: audioCatalog.slice(0, 32) } : {}),
    ...(typeof subtitleTrackId === 'string' ? { subtitleTrackId } : {}),
    // The picture the Mac sent, for the TV's format notice (2026-12-15): 'hdr10' kept, 'sdr-converted' from HDR.
    ...(typeof picture === 'string' ? { picture } : {}),
    // The subtitle delay the Mac remembers for this film's folder (2026-12-15). None when 0.
    ...(subDelay !== undefined && subDelay !== 0 ? { subDelay } : {}),
    ...(reqOk(req) ? { req } : {}) // the request this film answers, if the TV asked for it (see `answer`)
  }, now);

// Subtitles for the film ALREADY loaded, learned after the load was sent. A torrent MP4 keeps its
// track list in an index at the end of the file, which the Mac can only read cheaply once the
// television has fetched it to start playing; see receiver-late-subtitles.js. The same list a load
// would have carried, for the film named by mediaId/epoch — the receiver ignores it for any other.
const subtitles = (sessionId, { mediaId, epoch, subtitles: list, now } = {}) =>
  envelope('subtitles', sessionId, {
    mediaId: mediaId == null ? null : String(mediaId),
    epoch: epoch == null ? null : String(epoch),
    subtitles: Array.isArray(list) ? list.slice() : []
  }, now);

const play = (sessionId, { now } = {}) => envelope('play', sessionId, {}, now);
const pause = (sessionId, { now } = {}) => envelope('pause', sessionId, {}, now);
const stop = (sessionId, { now } = {}) => envelope('stop', sessionId, {}, now);

// Up Next. To the TV: the card as the Mac shows it, sent again each second with the seconds left, or
// { close: true } to take it down. From the TV: { choice: 'play' | 'cancel' }. A TV app older than this
// ignores the type, and an older Mac never sends it, so either side alone behaves as before.
// The TV's Next episode button answers 'play' too, before the card is up: it names the film it was pressed on.
const upnext = (sessionId, { title, detail, left, seconds, still, close, now } = {}) => envelope('upnext', sessionId,
  close ? { close: true } : { title: String(title || '').slice(0, 256), detail: String(detail || '').slice(0, 256),
    left: Number.isInteger(left) ? left : 0, seconds: Number.isInteger(seconds) ? seconds : 0, still: !!still }, now);
const upnextChoice = (sessionId, { choice, mediaId, req, now } = {}) => envelope('upnext', sessionId,
  Object.assign({ choice }, mediaId ? { mediaId } : {}, reqOk(req) ? { req } : {}), now);
// The Next episode button: the second of film `mediaId` it comes up from, what follows, and whether that comes from the
// queue ("Play next"). { none: true }: nothing follows any more.
const nextbutton = (sessionId, { mediaId, sec, title, queue, none, now } = {}) => envelope('nextbutton', sessionId,
  none ? { mediaId, none: true } : { mediaId, sec, title: String(title || '').slice(0, 256), queue: !!queue }, now);
const activity = (sessionId, { now } = {}) => envelope('activity', sessionId, {}, now);
const alive = (sessionId, { now } = {}) => envelope('alive', sessionId, {}, now);
const away = (sessionId, { hidden, now } = {}) => envelope('away', sessionId, { hidden }, now);
// from 'episode' (2026-12-21): a row of the offer's episode list, `play`. 'remove': take the title off this TV's list.
// `id`: which title of the offer. Without one it is the first, as from a TV app that knows only that one.
// 'again' (2026-12-31): the film this TV last had from this Mac, at its saved place: Try again on "Can't play". No id:
// the film may be in no list the TV has seen (it was started from the Mac, or failed before it had a place).
const carryon = (sessionId, { from, play, id, now } = {}) => envelope('carryon', sessionId, Object.assign({ from }, from === 'episode' ? { play } : {}, id ? { id } : {}), now);
const subdelay = (sessionId, { mediaId, sec, now } = {}) => envelope('subdelay', sessionId, { mediaId, sec }, now);
// CH+ / CH−. To the TV: the episode's name, or { none: true }. From the TV: the direction and whether to play it.
const episode = (sessionId, { dir, title, none, now } = {}) => envelope('episode', sessionId,
  none ? { dir, none: true } : { dir, title: String(title || '').slice(0, 256) }, now);
// Episode picker. To the TV: the list (labels, the playing row) for one film. From the TV: the row picked.
// `playing`: the row of the film on the TV (sent as `now`; the builder's own `now` is the envelope's clock).
const episodes = (sessionId, { mediaId, show, season, items, playing, now } = {}) => envelope('episodes', sessionId,
  { mediaId, show: show || '', season: season || '', items: (items || []).map((i) => ({ label: String(i.label || '').slice(0, 256), n: Number.isInteger(i.n) ? i.n : null })), now: playing }, now);
const episodesPlay = (sessionId, { mediaId, play, now } = {}) => envelope('episodes', sessionId, { mediaId, play }, now);
// Fixed words only: the TV chooses its own wording, and no path or error text from this Mac reaches it.
const ANSWER = {
  request: ['carryon', 'episode', 'episodes', 'upnext', 'track'],
  working: ['opening', 'preparing'],
  refused: ['playing', 'casting', 'changed', 'gone'], // gone: only for a title named by its id, so never to an older TV
  failed: ['open', 'download', 'prepare', 'stopped', 'replaced', 'vpn', 'track']
};
const answerOk = (m) => ANSWER.request.includes(m.request) && (m.state === 'working' ? ANSWER.working.includes(m.stage)
  : (m.state === 'refused' || m.state === 'failed') && ANSWER[m.state].includes(m.reason));
// `req`: the TV's own number for the request, sent back so it can tell which one an answer is about.
const reqOk = (v) => Number.isInteger(v) && v >= 0 && v <= 1e9;
const cancel = (sessionId, { req, now } = {}) => envelope('cancel', sessionId, { req }, now);
const answer = (sessionId, { request, state, stage, reason, req, now } = {}) => envelope('answer', sessionId,
  Object.assign({ request, state }, reqOk(req) ? { req } : {}, state === 'working' ? { stage } : { reason }), now);
const episodeAsk = (sessionId, { dir, go, now } = {}) => envelope('episode', sessionId, { dir, go: !!go }, now);
// No title means "nothing to offer": the TV clears its card.
// `frame`, optional: a JPEG data URL of that spot (carry-frame.js). Never a link: the TV fetches nothing for it.
// `kind: 'next'` (2026-12-15): "Up next" after a finished episode: the next one's title and what was finished, no position.
// `gone` (2026-12-21), only with no offer: the name of the film the TV asked for that has left the Mac, so the TV can
// say why its card went. An older TV ignores it.
// `episodes` (2026-12-21), only with an offer: the folder's episode list ({ show, season, items, now }) for the card's
// Episodes button. An older TV ignores it.
// `id` and `more` (2026-12-22): the other titles for "Continue watching", in the same shape, without their pictures
// (lastframe). An older TV ignores them and shows the first one's card.
const offered = ({ id, kind, title, positionSec, durationSec, finished, at, frame, episodes }) => Object.assign(id ? { id } : {},
  kind === 'next' ? { kind, title, finished, at } : { title, positionSec, durationSec, at },
  typeof frame === 'string' ? { frame } : {}, episodes && Array.isArray(episodes.items) ? { episodes: { show: episodes.show || '', season: episodes.season || '',
    items: episodes.items.map((i) => ({ label: String(i.label || '').slice(0, 256), n: Number.isInteger(i.n) ? i.n : null })), now: episodes.now } } : {});
const lastwatched = (sessionId, { gone, more, now, ...first } = {}) => envelope('lastwatched', sessionId,
  typeof first.title !== 'string' ? (typeof gone === 'string' && gone ? { gone: gone.slice(0, 256) } : {})
    : Object.assign(offered(first), Array.isArray(more) && more.length ? { more: more.map(offered) } : {}), now);
const lastframe = (sessionId, { id, frame, now } = {}) => envelope('lastframe', sessionId, { id, frame }, now);
const laststill = (sessionId, { id, still, now } = {}) => envelope('laststill', sessionId, { id, still }, now);
const stillOk = (v) => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v); // tv-stills.js TOKEN: a token, not an address
const MAX_MORE = 32;
const idOk = (v) => typeof v === 'string' && /^[0-9a-f]{8,64}$/.test(v);
const episodesOk = (e) => !!e && typeof e === 'object' && Array.isArray(e.items) && e.items.length <= 300 && e.items.every((i) => i && typeof i.label === 'string' && i.label.length <= 256) &&
  Number.isInteger(e.now) && e.now >= 0 && e.now < e.items.length && typeof e.show === 'string' && e.show.length <= 256 && typeof e.season === 'string' && e.season.length <= 64;
// What is wrong with one offered title, or null.
function offeredWrong(t) {
  if (!t || typeof t !== 'object' || typeof t.title !== 'string' || t.title.length > 256 || !isFiniteNum(t.at)) return 'title';
  if (has(t, 'kind') ? t.kind !== 'next' || typeof t.finished !== 'string' || t.finished.length > 64
    : !isFiniteNum(t.positionSec) || !isFiniteNum(t.durationSec) || t.positionSec < 0 || t.durationSec <= 0 || t.positionSec >= t.durationSec) return 'place';
  if (has(t, 'id') && !idOk(t.id)) return 'id';
  if (has(t, 'episodes') && !episodesOk(t.episodes)) return 'episodes';
  if (has(t, 'frame') && !require('./carry-frame').valid(t.frame)) return 'frame';
  return null;
}
function lastwatchedWrong(m) {
  if (!has(m, 'title')) return has(m, 'gone') && (typeof m.gone !== 'string' || m.gone.length > 256) ? 'gone' : ['kind', 'episodes', 'frame', 'more'].find((k) => has(m, k)) || null;
  if (has(m, 'gone')) return 'gone';
  const wrong = offeredWrong(m);
  if (wrong || !has(m, 'more')) return wrong;
  // The TV says which one by its id, so each needs one, the first too.
  return !idOk(m.id) || !Array.isArray(m.more) || !m.more.length || m.more.length > MAX_MORE || m.more.some((t) => offeredWrong(t) || !has(t, 'id')) ? 'more' : null;
}
// mediaId: the film the news is about, so a report in flight when the film changes is not shown on the next one
// (review 2026-12-15). Optional: an older Mac sends none.
const download = (sessionId, { rate, sources, mediaId, now } = {}) => envelope('download', sessionId, { rate, sources, ...(typeof mediaId === 'string' ? { mediaId } : {}) }, now);

// Absolute seconds, never a delta. A relative seek would have to be resolved against a position the
// Mac only knows second-hand, and the ±30s remote keys are resolved on the TV where the true clock
// is — see the receiver app.
const seek = (sessionId, { toSec, now } = {}) =>
  envelope('seek', sessionId, { toSec: isFiniteNum(toSec) ? toSec : 0 }, now);

// ---- TV -> Mac -------------------------------------------------------------------------------

// The receiver's identity must be STABLE across reboots and DHCP leases, for the same reason
// device-memory.js keys on an id rather than an address: a profile keyed on an address gets silently
// transplanted onto whatever answers there next week.
const helloFrom = (sessionId, { receiverId, name, platform, version, now } = {}) =>
  envelope('hello', sessionId, {
    role: 'receiver',
    receiverId: receiverId == null ? null : String(receiverId),
    name: name == null ? null : String(name),
    platform: platform == null ? null : String(platform),
    version: version == null ? null : String(version)
  }, now);

// Every report the receiver makes about media names BOTH the film (mediaId) and the transport
// (epoch) it is holding — the two facts shouldLoad and the position mapping need together.
const loaded = (sessionId, { mediaId, epoch, durationSec, now } = {}) =>
  envelope('loaded', sessionId, {
    mediaId: mediaId == null ? null : String(mediaId),
    epoch: epoch == null ? null : String(epoch),
    durationSec: isFiniteNum(durationSec) ? durationSec : null
  }, now);

// `flags` is where noisy-but-informative DOM events go — `stalled`, `waiting` — precisely so they
// stay out of `state`. See the STATES comment.
const state = (sessionId, { mediaId, epoch, state: st, flags, now } = {}) =>
  envelope('state', sessionId, {
    mediaId: mediaId == null ? null : String(mediaId),
    epoch: epoch == null ? null : String(epoch),
    state: String(st || 'idle'),
    flags: Array.isArray(flags) ? flags.slice() : []
  }, now);

// The core telemetry. `bufferedUntil` is included because it distinguishes the two failures that
// look identical from the Mac: a receiver that is starved (buffer at the play head) from one that is
// wedged with data in hand (buffer far ahead, clock still) — the exact distinction that took the VOD
// investigation days to make.
const position = (sessionId, { mediaId, epoch, currentTime, durationSec, paused, bufferedUntil, now } = {}) =>
  envelope('position', sessionId, {
    mediaId: mediaId == null ? null : String(mediaId),
    epoch: epoch == null ? null : String(epoch),
    currentTime: isFiniteNum(currentTime) ? currentTime : null,
    durationSec: isFiniteNum(durationSec) ? durationSec : null,
    paused: !!paused,
    bufferedUntil: isFiniteNum(bufferedUntil) ? bufferedUntil : null
  }, now);

// `code` and `message` are carried verbatim from the player. They are CONTEXT, not a capability
// signal: device-memory.js is explicit that a failure is not attributable to any one property, and
// nothing here may be used to narrow a device profile.
const error = (sessionId, { mediaId, epoch, code, message, fatal, now } = {}) =>
  envelope('error', sessionId, {
    mediaId: mediaId == null ? null : String(mediaId),
    epoch: epoch == null ? null : String(epoch),
    code: code == null ? null : String(code),
    message: message == null ? null : String(message),
    fatal: !!fatal
  }, now);

// What the receiver believes it can do. REPORTED, in device-profile.js's ranking — weaker than
// `observed`, and the hub must never file it as the latter. Only media that actually played writes
// an observation.
const capabilities = (sessionId, { reported, now } = {}) =>
  envelope('capabilities', sessionId, { reported: reported && typeof reported === 'object' ? reported : {} }, now);

// ---- pairing and authentication ---------------------------------------------------------------

// Mac -> TV. The code the human will read off the screen, and when it stops working.
//
// The code travels over an UNAUTHENTICATED socket, which is safe because it is not a secret: it
// authenticates nothing. Its only job is to bind the connection that asked to pair to the screen the
// human is looking at. An eavesdropper who learns the code gains nothing, because only the Mac's own
// UI can redeem it, and the human types the code from THEIR television.
const pairChallenge = (sessionId, { code, expiresAt, now: n } = {}) =>
  envelope('pair.challenge', sessionId, { code: String(code), expiresAt: Number(expiresAt) || 0 }, n);

// Mac -> TV. The long-term credential, sent EXACTLY ONCE, at the moment a human approved it.
// After this it is never transmitted again — see receiver-registry's proofFor.
// `answers` and `macName` as in auth.ok (below), which a TV that was just paired does not get until it reconnects.
const pairAccepted = (sessionId, { receiverId, token, displayName, macName, app, tvApp, now: n } = {}) =>
  envelope('pair.accepted', sessionId, {
    receiverId: String(receiverId), token: String(token),
    answers: true,
    again: true,
    displayName: displayName == null ? null : String(displayName),
    ...(macName ? { macName: String(macName) } : {}),
    ...(app ? { app: String(app) } : {}), ...(tvApp ? { tvApp: String(tvApp) } : {})
  }, n);

const pairDeclined = (sessionId, { reason, now: n } = {}) =>
  envelope('pair.declined', sessionId, { reason: String(reason || 'declined') }, n);

// TV -> Mac. Proof of possession, never the credential itself.
// `challenge` (receiver 0.6.0+) is the TV's own fresh nonce: the Mac must answer it in auth.ok to
// show it holds the same credential. Optional on the wire so an older receiver still authenticates.
const auth = (sessionId, { receiverId, proof, challenge, now: n } = {}) =>
  envelope('auth', sessionId, {
    receiverId: String(receiverId), proof: String(proof),
    ...(challenge != null ? { challenge: String(challenge) } : {})
  }, n);

// `proof` is the Mac's answer to the TV's challenge — see receiver-registry's controllerProof. A
// 0.6.0+ receiver refuses an auth.ok without a valid one; an older receiver ignores the field.
// `macName` (2026-12-15) is the Mac's Computer Name, for the TV to say which Mac it is connected to. It goes in
// auth.ok, after the TV has proved itself, because it often carries a person's name. An older TV ignores it.
// `app` and `tvApp` (2026-12-30): which Spritz this is, and which TV app it was released with (receiver-version.js).
// The TV says its own version in its greeting; this is the other half, so either side can tell when the two do not
// fit and a bug report can carry both. After the proof, like `macName`. An older TV ignores them.
const authOk = (sessionId, { receiverId, displayName, proof, macName, app, tvApp, now: n } = {}) =>
  envelope('auth.ok', sessionId, {
    receiverId: String(receiverId),
    answers: true, // this Mac answers requests and takes Cancel; an older one does not say so, and the TV keeps its timers
    again: true, // it knows carryon `again` (2026-12-31): a TV shows Try again on "Can't play" only to a Mac that says so
    displayName: displayName == null ? null : String(displayName),
    ...(proof != null ? { proof: String(proof) } : {}),
    ...(macName ? { macName: String(macName) } : {}),
    ...(app ? { app: String(app) } : {}), ...(tvApp ? { tvApp: String(tvApp) } : {})
  }, n);

// The reason is deliberately coarse — 'bad proof', 'revoked', 'unknown receiver'. Enough for a human
// reading a log to act, not enough to help someone probe which receiver ids exist by watching how
// the answers differ in detail.
const authFailed = (sessionId, { reason, now: n } = {}) =>
  envelope('auth.failed', sessionId, { reason: String(reason || 'failed') }, n);

// ---- parsing ---------------------------------------------------------------------------------

// Returns { ok: true, msg } or { ok: false, why }. Never throws: this parses bytes that arrived over
// a network from another machine, and a malformed frame must close a connection deliberately rather
// than take down the process.
function parse(text) {
  let m;
  try { m = JSON.parse(String(text)); } catch (e) { return { ok: false, why: 'not JSON' }; }
  if (!m || typeof m !== 'object' || Array.isArray(m)) return { ok: false, why: 'not an object' };
  if (!has(m, 'v') || m.v !== PROTOCOL_VERSION) return { ok: false, why: 'unsupported protocol version ' + m.v };
  if (!has(m, 'type') || typeof m.type !== 'string') return { ok: false, why: 'missing type' };
  if (!COMMANDS.includes(m.type) && !EVENTS.includes(m.type)) return { ok: false, why: 'unknown type ' + m.type };
  for (const field of ['mediaId', 'epoch']) {
    if (has(m, field) && m[field] !== null && typeof m[field] !== 'string') return { ok: false, why: 'invalid ' + field };
  }
  if (m.type === 'state') {
    if (!STATES.includes(m.state)) return { ok: false, why: 'invalid state' };
    if (has(m, 'flags') && (!Array.isArray(m.flags) || m.flags.some(flag => typeof flag !== 'string'))) return { ok: false, why: 'invalid flags' };
  }
  if (m.type === 'auth' && has(m, 'challenge') && (typeof m.challenge !== 'string' || !/^[0-9a-f]{32,128}$/.test(m.challenge))) return { ok: false, why: 'invalid challenge' };
  if (m.type === 'auth.ok' && has(m, 'proof') && (typeof m.proof !== 'string' || !/^[0-9a-f]{64}$/.test(m.proof))) return { ok: false, why: 'invalid proof' };
  if (m.type === 'auth.ok' && has(m, 'macName') && (typeof m.macName !== 'string' || m.macName.length > 64)) return { ok: false, why: 'invalid macName' };
  if ((m.type === 'auth.ok' || m.type === 'pair.accepted') && ['app', 'tvApp'].some((k) => has(m, k) && (typeof m[k] !== 'string' || !VERSION_TEXT.test(m[k])))) return { ok: false, why: 'invalid version' };
  if (m.type === 'load' && has(m, 'subtitles') && !validSubtitleList(m.subtitles)) return { ok: false, why: 'invalid subtitles' };
  if (m.type === 'subtitles' && (typeof m.mediaId !== 'string' || !validSubtitleList(m.subtitles) || !m.subtitles.length)) return { ok: false, why: 'invalid subtitles' };
  if (m.type === 'select-track' && (!['audio', 'subtitle'].includes(m.kind) || typeof m.trackId !== 'string' || m.trackId.length > 32 || (m.kind === 'subtitle' && !validSubtitleId(m.trackId)) || typeof m.mediaId !== 'string')) return { ok: false, why: 'invalid track selection' };
  if (m.type === 'load' && has(m, 'audioCatalog') && (!Array.isArray(m.audioCatalog) || m.audioCatalog.length > 32 || m.audioCatalog.some(t => !t || typeof t.id !== 'string' || t.id.length > 32 || !/^source-audio-\d+$/.test(t.id) || typeof t.title !== 'string' || t.title.length > 128 || typeof t.lang !== 'string' || t.lang.length > 64 || typeof t.selected !== 'boolean' ||
    (has(t, 'channels') && (!Number.isInteger(t.channels) || t.channels < 1 || t.channels > 16)) ||
    (has(t, 'codec') && (typeof t.codec !== 'string' || !/^[a-z0-9_]{1,16}$/.test(t.codec)))))) return { ok: false, why: 'invalid source audio catalog' };
  if (m.type === 'load' && has(m, 'subtitleTrackId') && !validSubtitleId(m.subtitleTrackId)) return { ok: false, why: 'invalid subtitle selection' };
  if (m.type === 'load' && has(m, 'picture') && !['hdr10', 'sdr-converted'].includes(m.picture)) return { ok: false, why: 'invalid picture' };
  if (m.type === 'tracks') {
    if (typeof m.mediaId !== 'string' || !m.tracks || !['audio', 'subtitles'].every(kind => Array.isArray(m.tracks[kind]) && m.tracks[kind].length <= (kind === 'subtitles' ? 128 : 32) && m.tracks[kind].every(t => t && typeof t.id === 'string' && t.id.length <= 32 && (kind !== 'subtitles' || validSourceSubtitleId(t.id) && validSubtitleMetadata(t)) && typeof t.title === 'string' && t.title.length <= 128 && typeof t.lang === 'string' && t.lang.length <= 64 && typeof t.selected === 'boolean'))) return { ok: false, why: 'invalid tracks' };
  }
  if (m.type === 'tracks' && m.tracks.subtitles.some(t => has(t, 'readyState') && (!Number.isInteger(t.readyState) || t.readyState < 0 || t.readyState > 3) || has(t, 'cueCount') && (!Number.isInteger(t.cueCount) || t.cueCount < 0 || t.cueCount > 1000000))) return { ok: false, why: 'invalid subtitle readiness' };
  if (m.type === 'load' && has(m, 'timelineOrigin') && (!isFiniteNum(m.timelineOrigin) || m.timelineOrigin < 0 || !isFiniteNum(m.sourceDuration) || m.sourceDuration <= m.timelineOrigin || m.epoch != null || m.startSec < m.timelineOrigin)) return { ok: false, why: 'invalid logical timeline' };
  const times = m.type === 'position' ? ['currentTime', 'durationSec', 'bufferedUntil', 'requestedTime']
    : m.type === 'loaded' ? ['durationSec'] : m.type === 'load' ? ['startSec'] : m.type === 'seek' ? ['toSec'] : [];
  for (const field of times) {
    if (has(m, field) && m[field] !== null && (!isFiniteNum(m[field]) || m[field] < 0)) {
      return { ok: false, why: 'invalid ' + field };
    }
  }
  if (m.type === 'hello' && has(m, 'playing') && m.playing !== null) {
    const playing = m.playing;
    if (!playing || typeof playing !== 'object' || Array.isArray(playing)) return { ok: false, why: 'invalid playing' };
    for (const field of ['mediaId', 'epoch']) {
      if (has(playing, field) && playing[field] !== null && typeof playing[field] !== 'string') return { ok: false, why: 'invalid playing.' + field };
    }
    for (const field of ['currentTime', 'durationSec', 'bufferedUntil', 'requestedTime']) {
      if (has(playing, field) && playing[field] !== null && (!isFiniteNum(playing[field]) || playing[field] < 0)) return { ok: false, why: 'invalid playing.' + field };
    }
    if (has(playing, 'state') && !STATES.includes(playing.state)) return { ok: false, why: 'invalid playing.state' };
    if (has(playing, 'paused') && typeof playing.paused !== 'boolean') return { ok: false, why: 'invalid playing.paused' };
  }
  if (m.type === 'hello' && has(m, 'stopped') && m.stopped !== null) { // the film last stopped on the TV, and how long ago
    const s = m.stopped;
    if (!s || typeof s !== 'object' || typeof s.mediaId !== 'string' || !isFiniteNum(s.agoMs) || s.agoMs < 0) return { ok: false, why: 'invalid stopped' };
  }
  // The film a TV is waiting for because this Mac fell silent, and where its picture stopped (2026-12-30). Said beside
  // an empty `playing`, which is the truth: it holds nothing. The Mac decides what to believe (receiver-service.js).
  if (m.type === 'hello' && has(m, 'lost') && m.lost !== null) {
    const l = m.lost;
    if (!l || typeof l !== 'object' || typeof l.mediaId !== 'string' || !l.mediaId || l.mediaId.length > 512 || !isFiniteNum(l.at) || l.at < 0) return { ok: false, why: 'invalid lost' };
  }
  if (m.type === 'upnext') {
    if (has(m, 'choice') && m.choice !== 'play' && m.choice !== 'cancel') return { ok: false, why: 'invalid upnext choice' };
    if (['title', 'detail'].some(k => has(m, k) && (typeof m[k] !== 'string' || m[k].length > 256))) return { ok: false, why: 'invalid upnext text' };
    if (['left', 'seconds'].some(k => has(m, k) && (!Number.isInteger(m[k]) || m[k] < 0 || m[k] > 600))) return { ok: false, why: 'invalid upnext count' };
    if (['still', 'close'].some(k => has(m, k) && typeof m[k] !== 'boolean')) return { ok: false, why: 'invalid upnext flag' };
  }
  if (m.type === 'nextbutton' && (typeof m.mediaId !== 'string' || !m.mediaId || (has(m, 'none') ? m.none !== true : !isFiniteNum(m.sec) || m.sec < 0) ||
    (has(m, 'title') && (typeof m.title !== 'string' || m.title.length > 256)) || (has(m, 'queue') && typeof m.queue !== 'boolean'))) return { ok: false, why: 'invalid nextbutton' };
  if (m.type === 'away' && typeof m.hidden !== 'boolean') return { ok: false, why: 'invalid away' };
  if (m.type === 'carryon' && (has(m, 'id') && !idOk(m.id) || !['resume', 'start', 'again'].includes(m.from) && !(m.from === 'remove' && has(m, 'id')) &&
    !(m.from === 'episode' && Number.isInteger(m.play) && m.play >= 0 && m.play < 1000))) return { ok: false, why: 'invalid carryon' };
  if (m.type === 'lastwatched') { const wrong = lastwatchedWrong(m); if (wrong) return { ok: false, why: 'invalid lastwatched ' + wrong }; }
  if (m.type === 'lastframe' && (!idOk(m.id) || !require('./carry-frame').valid(m.frame))) return { ok: false, why: 'invalid lastframe' };
  if (m.type === 'laststill' && (!idOk(m.id) || !stillOk(m.still))) return { ok: false, why: 'invalid laststill' };
  if (['carryon', 'episode', 'episodes', 'upnext', 'answer', 'cancel', 'load'].includes(m.type) && (has(m, 'req') ? !reqOk(m.req) : m.type === 'cancel')) return { ok: false, why: 'invalid req' };
  if (m.type === 'answer' && !answerOk(m)) return { ok: false, why: 'invalid answer' };
  if (m.type === 'episodes' && (has(m, 'play') ? (!Number.isInteger(m.play) || m.play < 0 || m.play > 9999) :
    (!Array.isArray(m.items) || m.items.length > 300 || m.items.some((i) => !i || typeof i.label !== 'string' || i.label.length > 256) ||
     !Number.isInteger(m.now) || m.now < 0 || m.now >= m.items.length ||
     (has(m, 'show') && (typeof m.show !== 'string' || m.show.length > 256)) || (has(m, 'season') && (typeof m.season !== 'string' || m.season.length > 64))))) return { ok: false, why: 'invalid episodes' };
  if (m.type === 'episode' && (m.dir !== 'next' && m.dir !== 'prev' || (has(m, 'go') && typeof m.go !== 'boolean') ||
    (has(m, 'none') && typeof m.none !== 'boolean') || (has(m, 'title') && (typeof m.title !== 'string' || m.title.length > 256)))) return { ok: false, why: 'invalid episode' };
  if (m.type === 'subdelay' && (typeof m.mediaId !== 'string' || !m.mediaId || m.mediaId.length > 256 || !isFiniteNum(m.sec) || Math.abs(m.sec) > 30)) return { ok: false, why: 'invalid subdelay' };
  if (m.type === 'load' && has(m, 'subDelay') && (!isFiniteNum(m.subDelay) || Math.abs(m.subDelay) > 30)) return { ok: false, why: 'invalid load subDelay' };
  if (m.type === 'download' && (!isFiniteNum(m.rate) || m.rate < 0 || !Number.isInteger(m.sources) || m.sources < 0 || m.sources > 100000 || (has(m, 'mediaId') && (typeof m.mediaId !== 'string' || m.mediaId.length > 256)))) return { ok: false, why: 'invalid download' };
  if (m.type === 'position' && has(m, 'seeking') && typeof m.seeking !== 'boolean') return { ok: false, why: 'invalid seeking' };
  if (m.type === 'position' && has(m, 'paused') && typeof m.paused !== 'boolean') return { ok: false, why: 'invalid paused' };
  return { ok: true, msg: m };
}

const serialize = (msg) => JSON.stringify(msg);

module.exports = {
  PROTOCOL_VERSION, STATES, PRE_AUTH_ALLOWED, POST_AUTH_ONLY,
  pairChallenge, pairAccepted, pairDeclined, auth, authOk, authFailed,
  envelope, parse, serialize,
  hello, load, subtitles, play, pause, seek, stop, upnext, upnextChoice, nextbutton, alive, activity, away, download, lastwatched, lastframe, laststill, carryon, subdelay, episode, episodeAsk, episodes, episodesPlay, answer, answerOk, ANSWER, cancel,
  helloFrom, loaded, state, position, error, capabilities
};
