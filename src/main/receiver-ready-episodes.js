'use strict';
// Episodes from the Ready screen (mockup tv-redesign/episodes, screens A/B; 2026-12-21). The "You stopped here" offer
// carries the episode list of the folder its film is in, and a row the TV picks maps back to that file. A torrent
// season pack uses the files the window noted with the TV's last film (receiver-last.js `pack`): once a torrent
// stops, the Mac no longer holds its file list.
const path = require('path');
const { split, make } = require('../renderer/episode-key');
const { listFor } = require('./receiver-episodes');
const { isLocalPath } = require('./local-path');

async function folderOf(key, siblingsOf) {
  const k = split(key);
  if (k.fileIndex !== null || !isLocalPath(k.src)) return null;
  const s = await siblingsOf(k.src).catch(() => null);
  if (!s || !Array.isArray(s.files) || s.files.length < 2 || !(s.index >= 0)) return null;
  return s;
}

// A torrent key's place in the noted pack: { src, files: [{ name, index }], index } or null.
function packOf(key, pack) {
  const k = split(key);
  if (k.fileIndex === null || !Array.isArray(pack) || pack.length < 2) return null;
  const at = pack.findIndex((f) => f && f.index === k.fileIndex);
  return at >= 0 ? { src: k.src, files: pack, index: at } : null;
}

// Where the list comes from: { names, index, keyAt(i), nameAt(i) } or null.
async function sourceOf(key, siblingsOf, pack) {
  const p = packOf(key, pack);
  if (p) return { names: p.files.map((f) => f.name), index: p.index, keyAt: (i) => make(p.src, p.files[i].index), nameAt: (i) => p.files[i].name };
  const s = await folderOf(key, siblingsOf);
  return s ? { names: s.files, index: s.index, keyAt: (i) => path.join(s.dir, s.files[i]), nameAt: (i) => s.files[i] } : null;
}

// { show, season, items, now } for the TV, or null.
async function listForKey(key, siblingsOf, pack) {
  const s = await sourceOf(key, siblingsOf, pack);
  const l = s && listFor(s.names, s.index);
  return l ? { show: l.show, season: l.season, items: l.items, now: l.now } : null;
}

// The row the TV picked, from the same list: { key, title } or null.
async function pickRow(key, row, siblingsOf, pack) {
  const s = await sourceOf(key, siblingsOf, pack);
  const l = s && listFor(s.names, s.index);
  if (!l || !Number.isInteger(row) || row < 0 || row >= l.items.length) return null;
  return { key: s.keyAt(l.first + row), title: s.nameAt(l.first + row) };
}

// What the offer shows and what each row plays: { key, list: { show, season, items, now }, rows: [{ key, title }] }
// or null. The Mac keeps it with the offer, so a pick maps to the row the TV showed even if the folder changed since.
// opts.timeoutMs: give up (null) on a folder that doesn't answer in time, so the card is never held back by a
// share that has dropped (review 2026-12-21 #4).
async function offerFor(key, siblingsOf, pack, opts) {
  const ms = opts && opts.timeoutMs;
  let timer = null;
  const late = ms > 0 ? new Promise((r) => { timer = setTimeout(() => r(null), ms); }) : null;
  const s = await (late ? Promise.race([sourceOf(key, siblingsOf, pack), late]) : sourceOf(key, siblingsOf, pack)).finally(() => clearTimeout(timer));
  const l = s && listFor(s.names, s.index);
  if (!l) return null;
  const rows = l.items.map((_, i) => ({ key: s.keyAt(l.first + i), title: s.nameAt(l.first + i) }));
  return { key, list: { show: l.show, season: l.season, items: l.items, now: l.now }, rows };
}

// The row the TV picked from that offer: { key, title } or null (another film's offer, or no such row).
function pickOffered(offered, key, row) {
  if (!offered || offered.key !== key || !Number.isInteger(row) || row < 0 || row >= offered.rows.length) return null;
  return Object.assign({}, offered.rows[row]);
}

// The path of a picked row (folders); kept for callers that only need the key.
async function keyForRow(key, row, siblingsOf, pack) {
  const r = await pickRow(key, row, siblingsOf, pack);
  return r ? r.key : null;
}

module.exports = { listForKey, pickRow, keyForRow, offerFor, pickOffered };
