'use strict';
// "You stopped here" (2026-12-15, mockup next/tv-next.html `carryon`) and "Continue watching" (2026-12-22, mockup
// up-to-par `continue`) on the TV. The Mac remembers what was played on each Spritz TV, one entry per title: its history
// key (the same key Continue Watching uses, so a season-pack episode stays itself), its title and when. Where to resume
// comes from history, not from here, so there is one place a position lives.
// One small JSON file; a file that cannot be read is kept aside, never overwritten. The last title keeps the shape it
// had when it was the only one, with the others in `more`, so an older Spritz still reads the file.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { finishedBy } = require('./finished');
const { parse } = require('./series-next');
const { isLocalPath } = require('./local-path');
const { split } = require('../renderer/episode-key');

const MAX_TVS = 32;
const MAX_TITLES = 20; // per TV. It shows 8 (receiver-continue.js); the others fill in for what can't be offered now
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

// What is one title: a torrent with all its files, one show's episodes in a folder, anything else by itself.
function titleOf(e) {
  const { src } = split(e.key);
  const hash = /^magnet:.*?\bxt=urn:btih:([a-z0-9]+)/i.exec(src); // the same torrent, however its link was written
  if (hash) return hash[1].toLowerCase();
  if (!isLocalPath(src) || /\.torrent$/i.test(src)) return src;
  const p = parse(path.basename(src));
  return p && /^(se|ep)\|/.test(p.key) ? path.dirname(src) + '/' + p.key : src;
}

function createStore(file) {
  const data = new Map(); // receiverId -> its titles, the last one played first
  let writable = true;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new SyntaxError('not an object');
    for (const [id, v] of Object.entries(parsed)) {
      const e = entry(v);
      if (str(id, 128) && e) data.set(id, [e, ...(Array.isArray(v.more) ? v.more : []).map(entry).filter(Boolean)].slice(0, MAX_TITLES));
    }
  } catch (e) {
    if (e.code !== 'ENOENT') {
      try { fs.copyFileSync(file, file + '.invalid-' + crypto.randomBytes(6).toString('hex'), fs.constants.COPYFILE_EXCL); }
      catch (err) { writable = false; }
    }
  }
  function flush() {
    if (!writable) return false;
    const tmp = file + '.tmp-' + crypto.randomBytes(6).toString('hex');
    const all = Object.fromEntries([...data].map(([id, [e, ...more]]) => [id, more.length ? { ...e, more } : e]));
    try { fs.writeFileSync(tmp, JSON.stringify(all)); fs.renameSync(tmp, file); return true; }
    catch (e) { try { fs.unlinkSync(tmp); } catch (err) {} return false; }
  }
  function note(receiverId, key, title, at, next, pack) {
    const e = entry({ key, title: typeof title === 'string' ? title.slice(0, 256) : '', at, next, pack });
    if (!str(receiverId, 128) || !e) return false;
    const others = (data.get(receiverId) || []).filter((o) => titleOf(o) !== titleOf(e));
    data.set(receiverId, [e, ...others].slice(0, MAX_TITLES));
    const ids = [...data.keys()];
    if (ids.length > MAX_TVS) {
      ids.sort((a, b) => data.get(a)[0].at - data.get(b)[0].at);
      for (const id of ids.slice(0, ids.length - MAX_TVS)) data.delete(id);
    }
    return flush();
  }
  // This film ran to its end. Its place leaves history then, so this is all that is left to say the next one may be offered.
  function ended(key) {
    const over = [...data.values()].flat().filter((e) => e.key === key && !e.ended);
    for (const e of over) e.ended = true;
    return over.length > 0 && flush();
  }
  // "Remove from list" on the TV: this title, on this TV only. Its place in history stays.
  function remove(receiverId, e) {
    const list = data.get(receiverId) || [], left = list.filter((o) => titleOf(o) !== titleOf(e));
    if (left.length === list.length) return false;
    if (left.length) data.set(receiverId, left); else data.delete(receiverId);
    return flush();
  }
  return {
    note,
    ended,
    remove,
    get: (receiverId) => (data.has(receiverId) ? Object.assign({}, data.get(receiverId)[0]) : null),
    list: (receiverId) => (data.get(receiverId) || []).map((e) => Object.assign({}, e)),
    forget: (receiverId) => { data.delete(receiverId); return flush(); },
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
// `still`: where a picture of it would come from ({ file, sec }), or null: only a file on this Mac has one.
// deps: historyGet(key), finished(place) -> 'known' | 'guess' | null, check(src) -> { missing, slow },
// nextLocal(path) -> { key, title } | null, frame(path, sec), which may be left out: then nothing is grabbed here.
async function choose(e, deps) {
  if (!e) return null;
  const hist = deps.historyGet(e.key);
  const src = split(e.key).src;
  const c = (await deps.check(src)) || {};
  const local = (p) => isLocalPath(p);
  const over = hist ? (deps.finished || finishedBy)(hist) : e.ended ? 'known' : null;
  const next = over ? await nextOf(e, hist, src, c, deps, local) : null;
  if (next || over === 'known') return next;
  const resume = offer(e, hist, !!c.missing);
  if (!resume) return null;
  const still = local(src) && !c.slow ? { file: src, sec: resume.positionSec } : null;
  const frame = still && deps.frame ? await deps.frame(still.file, still.sec) : null;
  if (frame) resume.frame = frame;
  return { offer: resume, key: e.key, next: false, slow: !!c.slow, still };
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
  const still = local(nsrc) && !nc.slow ? { file: nsrc, sec: NEXT_FRAME_SEC } : null;
  const frame = still && deps.frame ? await deps.frame(still.file, still.sec) : null;
  if (frame) out.frame = frame;
  return { offer: out, key: next.key, next: true, slow: !!nc.slow, still };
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

module.exports = { createStore, titleOf, offer, choose, displayTitle, episodeCode, MAX_TVS, MAX_TITLES };
