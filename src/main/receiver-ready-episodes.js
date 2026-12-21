'use strict';
// Episodes from the Ready screen (mockup tv-redesign/episodes, screens A/B; 2026-12-21). The "You stopped here" offer
// carries the episode list of the folder its film is in, and a row the TV picks maps back to that file. Local
// folders only: once a torrent stops, the Mac no longer holds its pack's file list.
const path = require('path');
const { split } = require('../renderer/episode-key');
const { listFor } = require('./receiver-episodes');

async function folderOf(key, siblingsOf) {
  const k = split(key);
  if (k.fileIndex !== null || typeof k.src !== 'string' || !k.src.startsWith('/')) return null;
  const s = await siblingsOf(k.src).catch(() => null);
  if (!s || !Array.isArray(s.files) || s.files.length < 2 || !(s.index >= 0)) return null;
  return s;
}

// { show, season, items, now } for the TV, or null.
async function listForKey(key, siblingsOf) {
  const s = await folderOf(key, siblingsOf);
  const l = s && listFor(s.files, s.index);
  return l ? { show: l.show, season: l.season, items: l.items, now: l.now } : null;
}

// The key (a path) of the row the TV picked, from the same list, or null.
async function keyForRow(key, row, siblingsOf) {
  const s = await folderOf(key, siblingsOf);
  const l = s && listFor(s.files, s.index);
  if (!l || !Number.isInteger(row) || row < 0 || row >= l.items.length) return null;
  return path.join(s.dir, s.files[l.first + row]);
}

module.exports = { listForKey, keyForRow };
