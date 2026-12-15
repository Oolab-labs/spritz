'use strict';
// "You stopped here" (2026-12-15, mockup next/tv-next.html `carryon`). The Mac remembers the last film played on
// each Spritz TV: its history key (the same key Continue Watching uses, so a season-pack episode stays itself), its
// title and when. Where to resume comes from history, not from here, so there is one place a position lives.
// One small JSON file; a file that cannot be read is kept aside, never overwritten.
const fs = require('fs');
const crypto = require('crypto');

const MAX_TVS = 32;
const str = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;

function entry(v) {
  if (!v || typeof v !== 'object' || !str(v.key, 4096) || typeof v.title !== 'string' || v.title.length > 256 ||
      typeof v.at !== 'number' || !Number.isFinite(v.at)) return null;
  return { key: v.key, title: v.title, at: v.at };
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
  function note(receiverId, key, title, at) {
    const e = entry({ key, title: typeof title === 'string' ? title.slice(0, 256) : '', at });
    if (!str(receiverId, 128) || !e) return false;
    data[receiverId] = e;
    const ids = Object.keys(data);
    if (ids.length > MAX_TVS) {
      ids.sort((a, b) => data[a].at - data[b].at);
      for (const id of ids.slice(0, ids.length - MAX_TVS)) delete data[id];
    }
    return flush();
  }
  return {
    note,
    get: (receiverId) => (Object.prototype.hasOwnProperty.call(data, receiverId) ? Object.assign({}, data[receiverId]) : null),
    forget: (receiverId) => { delete data[receiverId]; return flush(); },
    flush
  };
}

// What the TV is offered, or null. The same rule Continue Watching follows: a place worth resuming (not in the
// first 30 s, not in the last 20 s) of a film that can still be opened.
function offer(e, hist, missing) {
  if (!e || !hist || missing) return null;
  const pos = Number(hist.pos), dur = Number(hist.dur);
  if (!Number.isFinite(pos) || !Number.isFinite(dur) || dur <= 0 || pos < 30 || pos > dur - 20) return null;
  return { title: e.title || (typeof hist.title === 'string' ? hist.title.slice(0, 256) : ''), positionSec: pos, durationSec: dur, at: e.at };
}

module.exports = { createStore, offer, MAX_TVS };
