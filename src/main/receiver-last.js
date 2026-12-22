'use strict';
// "You stopped here" (2026-12-15, mockup next/tv-next.html `carryon`). The Mac remembers the last film played on
// each Spritz TV: its history key (the same key Continue Watching uses, so a season-pack episode stays itself), its
// title and when. Where to resume comes from history, not from here, so there is one place a position lives.
// One small JSON file; a file that cannot be read is kept aside, never overwritten.
const fs = require('fs');
const crypto = require('crypto');
const { finishedBy } = require('./finished');
const { split } = require('../renderer/episode-key');

const MAX_TVS = 32;
const str = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;

const MAX_PACK = 500;
function entry(v) {
  if (!v || typeof v !== 'object' || !str(v.key, 4096) || typeof v.title !== 'string' || v.title.length > 256 ||
      typeof v.at !== 'number' || !Number.isFinite(v.at)) return null;
  const e = { key: v.key, title: v.title, at: v.at };
  // The next episode of a torrent pack, noted by the window (it alone knows the pack's files). A folder's next
  // episode is found when offered instead (choose()).
  if (v.next && typeof v.next === 'object' && str(v.next.key, 4096) && typeof v.next.title === 'string' && v.next.title.length <= 256) e.next = { key: v.next.key, title: v.next.title };
  // A torrent pack's files (2026-12-21), for the Ready screen's Episodes list: [{ name, index }], at most MAX_PACK.
  if (Array.isArray(v.pack) && v.pack.length >= 2 && v.pack.length <= MAX_PACK &&
      v.pack.every((f) => f && str(f.name, 256) && Number.isInteger(f.index) && f.index >= 0)) e.pack = v.pack.map((f) => ({ name: f.name, index: f.index }));
  if (v.ended === true) e.ended = true; // it ran to its end (ended() below)
  return e;
}

function createStore(file) {
  let data = {}, writable = true;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new SyntaxError('not an object');
    for (const [id, v] of Object.entries(parsed)) { const e = entry(v); if (str(id, 128) && e) data[id] = e; }
  } catch (e) {
    if (e.code !== 'ENOENT') {
      try { fs.copyFileSync(file, file + '.invalid-' + crypto.randomBytes(6).toString('hex'), fs.constants.COPYFILE_EXCL); }
      catch (err) { writable = false; }
    }
  }
  function flush() {
    if (!writable) return false;
    const tmp = file + '.tmp-' + crypto.randomBytes(6).toString('hex');
    try { fs.writeFileSync(tmp, JSON.stringify(data)); fs.renameSync(tmp, file); return true; }
    catch (e) { try { fs.unlinkSync(tmp); } catch (err) {} return false; }
  }
  function note(receiverId, key, title, at, next, pack) {
    const e = entry({ key, title: typeof title === 'string' ? title.slice(0, 256) : '', at, next, pack });
    if (!str(receiverId, 128) || !e) return false;
    data[receiverId] = e;
    const ids = Object.keys(data);
    if (ids.length > MAX_TVS) {
      ids.sort((a, b) => data[a].at - data[b].at);
      for (const id of ids.slice(0, ids.length - MAX_TVS)) delete data[id];
    }
    return flush();
  }
  // This film ran to its end. Its place leaves history then, so this is all that is left to say the next one may be offered.
  function ended(key) {
    const tvs = Object.values(data).filter((e) => e.key === key && !e.ended);
    for (const e of tvs) e.ended = true;
    return tvs.length > 0 && flush();
  }
  return {
    note,
    ended,
    get: (receiverId) => (Object.prototype.hasOwnProperty.call(data, receiverId) ? Object.assign({}, data[receiverId]) : null),
    forget: (receiverId) => { delete data[receiverId]; return flush(); },
    flush
  };
}

// How the card names it: an episode as "Show Name · S01E03" (the marker series-next.js reads), a film as it is.
// The title arrives as a file name, so dots and underscores between words become spaces and what follows the
// episode marker (quality, release group) is dropped.
function displayTitle(title) {
  const s = String(title || '').replace(/\.[a-z0-9]{2,4}$/i, '');
  const m = s.match(/^(.*?)(?<![a-z\d])s(\d{1,2})[\s._-]*e(\d{1,3})(?!\d)/i);
  if (!m) return s;
  const show = m[1].replace(/[._]+/g, ' ').replace(/[\s-]+$/, '').trim();
  const code = 'S' + String(+m[2]).padStart(2, '0') + 'E' + String(+m[3]).padStart(2, '0');
  return show ? show + ' · ' + code : code;
}

// "S01E03" from a display title, or null.
function episodeCode(display) {
  const m = /(?:^|· )(S\d{2}E\d{2,3})$/.exec(String(display || ''));
  return m ? m[1] : null;
}

const NEXT_FRAME_SEC = 90; // a frame from early in an episode nobody has watched yet: past most cold opens' black

// What this TV is offered, and the film that Resume / Play opens: { offer, key, next } or null.
// - Over (finished.js) and a next episode exists: "Up next" (mockup next/tv-next.html carrynext), opened with its own
//   history so a next episode already begun resumes. A folder's next episode comes from deps.nextLocal, a torrent
//   pack's from what the window noted.
// - Otherwise a place worth resuming: "You stopped here" (offer() below), with a frame for a local file. Also when it is
//   only a guess that the film is over and nothing follows it; not when it is known to be.
// deps: historyGet(key), finished(place) -> 'known' | 'guess' | null, check(src) -> { missing, slow },
// nextLocal(path) -> { key, title } | null, frame(path, sec).
async function choose(e, deps) {
  if (!e) return null;
  const hist = deps.historyGet(e.key);
  const src = split(e.key).src;
  const c = (await deps.check(src)) || {};
  const local = (p) => typeof p === 'string' && p.startsWith('/');
  const over = hist ? (deps.finished || finishedBy)(hist) : e.ended ? 'known' : null;
  const next = over ? await nextOf(e, hist, src, c, deps, local) : null;
  if (next || over === 'known') return next;
  const resume = offer(e, hist, !!c.missing);
  if (!resume) return null;
  const frame = local(src) && !c.slow ? await deps.frame(src, resume.positionSec) : null;
  if (frame) resume.frame = frame;
  return { offer: resume, key: e.key, next: false, slow: !!c.slow };
}

// "Up next" after a finished film, or null when nothing follows it.
async function nextOf(e, hist, src, c, deps, local) {
  let next = null;
  if (local(src)) next = c.slow ? null : await deps.nextLocal(src);
  else if (e.next) next = e.next;
  if (!next || !str(next.key, 4096)) return null;
  const nsrc = split(next.key).src;
  const nc = local(nsrc) ? ((await deps.check(nsrc)) || {}) : {};
  if (nc.missing) return null;
  const lastTitle = displayTitle(e.title || (hist && hist.title) || '');
  const out = { kind: 'next', title: displayTitle(next.title).slice(0, 256), finished: (episodeCode(lastTitle) || lastTitle).slice(0, 64), at: e.at };
  const frame = local(nsrc) && !nc.slow ? await deps.frame(nsrc, NEXT_FRAME_SEC) : null;
  if (frame) out.frame = frame;
  return { offer: out, key: next.key, next: true, slow: !!nc.slow };
}

// What the TV is offered, or null. The same rule Continue Watching follows: a place worth resuming (not in the
// first 30 s, not in the last 20 s) of a film that can still be opened.
function offer(e, hist, missing) {
  if (!e || !hist || missing) return null;
  const pos = Number(hist.pos), dur = Number(hist.dur);
  if (!Number.isFinite(pos) || !Number.isFinite(dur) || dur <= 0 || pos < 30 || pos > dur - 20) return null;
  const title = e.title || (typeof hist.title === 'string' ? hist.title : '');
  return { title: displayTitle(title).slice(0, 256), positionSec: pos, durationSec: dur, at: e.at };
}

module.exports = { createStore, offer, choose, displayTitle, episodeCode, MAX_TVS };
