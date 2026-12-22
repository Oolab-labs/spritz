'use strict';
// Where each film's credits start (credits.js), kept across launches. Not in watch history: a finished film leaves that,
// and an older version would call an entry with an extra field damaged. Names and paths are not written here, only a hash.
const fs = require('fs');
const crypto = require('crypto');
const { parse } = require('./series-next');

const MAX = 500;
const SAME_FILE_SEC = 5; // a TV's own reading of the length differs a little; another cut of the film differs more
const HASH = /^[a-f0-9]{16}$/;
const hash = (s) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 16);

// Episodes of one season run to the same credits. Only names with a show and a season in them count. parse() drops a
// file ending first and a title has none: without one added, "Show.S01E04" would lose its number.
function seasonOf(title) {
  const p = parse(String(title || '') + '.x');
  return p && /^se\|./.test(p.key) ? hash(p.key + '|' + p.season) : null;
}
function entry(v) {
  if (!v || typeof v !== 'object' || !Number.isFinite(v.at) || !Number.isFinite(v.dur) || !Number.isFinite(v.ts) || v.at <= 0 || v.at >= v.dur) return null;
  return Object.assign({ at: v.at, dur: v.dur, ts: v.ts }, typeof v.season === 'string' && HASH.test(v.season) ? { season: v.season } : {});
}

function createStore(file) {
  const data = {};
  // Unreadable or missing: start again. Everything here can be worked out from the films again.
  try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')) || {})) { const e = entry(v); if (HASH.test(k) && e) data[k] = e; } } catch (e) {}
  const own = (key, dur) => { const e = key && data[hash(key)]; return e && Math.abs(e.dur - dur) <= SAME_FILE_SEC ? e : null; };
  return {
    has: (key, dur) => !!own(key, dur),
    set(key, at, dur, title) {
      const season = seasonOf(title), e = entry({ at, dur, ts: Date.now(), season });
      if (!key || !e) return;
      data[hash(key)] = e;
      Object.keys(data).sort((a, b) => data[b].ts - data[a].ts).slice(MAX).forEach((k) => delete data[k]);
      const tmp = file + '.tmp-' + crypto.randomBytes(6).toString('hex');
      try { fs.writeFileSync(tmp, JSON.stringify(data)); fs.renameSync(tmp, file); } catch (err) { try { fs.unlinkSync(tmp); } catch (_) {} }
    },
    // Seconds into the film, or null. An episode without its own: as far before the end as in the rest of its season.
    at(key, dur, title) {
      const e = own(key, dur);
      if (e) return e.at;
      const season = seasonOf(title), left = season ? Object.values(data).filter((x) => x.season === season).map((x) => x.dur - x.at).sort((a, b) => a - b) : [];
      const usual = left[left.length >> 1];
      return usual > 0 && usual < dur / 2 ? dur - usual : null;
    }
  };
}

module.exports = { createStore };
