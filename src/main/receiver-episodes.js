'use strict';
// The episode list the Spritz TV app shows during a film (mockup tv-redesign/episodes, screen C; 2026-12-21).
// From the file names the Mac already walks for Previous / Next (season pack, queue or folder): one row per file,
// "Episode N", plus the episode's own title when the file name carries one ("Episode 6 · Dante Crowe"). No watched
// marks yet: those wait on Continue Watching positions being confirmed right.
const path = require('path');

const MAX = 200; // rows sent; a longer folder is cut to a window around the playing file
// Where a release name stops being a title: resolution, source, codec and group tags.
const TAGS = /^(\d{3,4}p|\d{3,4}x\d{3,4}|4k|uhd|hdr\d*|dv|web(-?dl|rip)?|blu-?ray|bd(rip)?|hdtv|dvd(rip)?|remux|x26[45]|h\.?26[45]|hevc|avc|aac|ac3|e?ac-?3|ddp?\d?(\.\d)?|dts|atmos|nf|amzn|dsnp|hmax|atvp|hulu|proper|repack|internal|multi|subs?)$/i;

function clean(s) { return String(s || '').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim(); }

function parse(name) {
  const base = path.basename(String(name || '')).replace(/\.[a-z0-9]{2,4}$/i, '');
  const m = base.match(/^(.*?)(?<![a-z\d])s(\d{1,2})[\s._-]*e(\d{1,3})(?!\d)(.*)$/i);
  if (!m) return { label: clean(base), n: null, show: '', season: null };
  const words = clean(m[4]).replace(/^[-\s]+/, '').split(' ');
  const title = [];
  for (const w of words) { if (!w || TAGS.test(w) || /^\[|^-/.test(w)) break; title.push(w); }
  const n = +m[3];
  return { label: 'Episode ' + n + (title.length ? ' · ' + title.join(' ') : ''), n, show: clean(m[1]).replace(/[\s-]+$/, ''), season: +m[2] };
}

// names: file names in play order; now: the playing one's index. null when there is nothing to choose between.
function listFor(names, now) {
  if (!Array.isArray(names) || names.length < 2 || !Number.isInteger(now) || now < 0 || now >= names.length) return null;
  const first = Math.max(0, Math.min(now - Math.floor(MAX / 2), names.length - MAX));
  const window = names.slice(first, first + MAX).map(parse);
  const cur = window[now - first];
  return {
    show: cur.show.slice(0, 256),
    season: cur.season !== null ? 'Season ' + cur.season : '',
    items: window.map((p) => ({ label: p.label.slice(0, 256) || 'Untitled', n: p.n })),
    now: now - first,
    first
  };
}

module.exports = { listFor, parse, MAX };
