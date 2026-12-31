'use strict';
// The big pictures for a TV's home screen ("the frame where you stopped", full size): the table the LAN server answers
// `/still/<token>.jpg` from. A token names one picture, of one film on one TV. The TV is sent the token, never an
// address, and builds the address from the Mac it is already connected to.
//
// In memory only: nothing here is written to disk, and nothing is read from it. About 24 pictures or 6 MB, the oldest
// first to go. A picture goes when its film is removed from the TV's list, when a newer list no longer has the film,
// when the TV is forgotten, and when a newer picture of the same film is put (the old token then stops working).
// The same picture put again keeps its token.
//
// `owner` is whatever the caller names the film on that TV by (main.js: the TV's id, a bar, the film's id on that TV).
// Nothing in here reads it; it is only compared.
const crypto = require('crypto');

const MAX_ONE = 600 * 1024;        // one picture: a 1920x1080 JPEG at quality 5 is about 150 KB
const MAX_COUNT = 24;
const MAX_BYTES = 6 * 1024 * 1024;
const TOKEN = /^[0-9a-f]{32}$/;    // 128 bits from the system's generator, as every film address on this server

const isJpeg = (b) => Buffer.isBuffer(b) && b.length >= 4 && b.length <= MAX_ONE && b[0] === 0xff && b[1] === 0xd8;

function createStills({ newToken = () => crypto.randomBytes(16).toString('hex'), maxCount = MAX_COUNT, maxBytes = MAX_BYTES } = {}) {
  const byToken = new Map(); // token -> { owner, bytes }, in the order they were put
  const byOwner = new Map(); // owner -> token
  let total = 0;

  function forget(token) {
    const e = byToken.get(token);
    if (!e) return;
    byToken.delete(token); total -= e.bytes.length;
    if (byOwner.get(e.owner) === token) byOwner.delete(e.owner);
  }
  // Keep a picture of `owner`. Returns its token, or null when it is not a picture this table takes.
  function put(owner, bytes) {
    if (typeof owner !== 'string' || !owner || !isJpeg(bytes)) return null;
    if (byOwner.has(owner)) {
      // The same picture again (the list is sent to the TV each time a film stops, and names every picture with it):
      // it keeps its token, so the TV does not fetch what it already holds. Named again, it is in use: it moves to
      // the young end of "the oldest goes first".
      const held = byOwner.get(owner), e = byToken.get(held);
      if (e && e.bytes.equals(bytes)) { byToken.delete(held); byToken.set(held, e); return held; }
      forget(held);
    }
    const token = newToken();
    if (!TOKEN.test(token) || byToken.has(token)) return null;
    byToken.set(token, { owner, bytes }); byOwner.set(owner, token); total += bytes.length;
    while (byToken.size > maxCount || total > maxBytes) forget(byToken.keys().next().value);
    return byToken.has(token) ? token : null;
  }
  function get(token) {
    if (typeof token !== 'string' || !TOKEN.test(token)) return null;
    const e = byToken.get(token);
    return e ? e.bytes : null;
  }
  const tokenOf = (owner) => byOwner.get(owner) || null;
  const drop = (owner) => { if (byOwner.has(owner)) forget(byOwner.get(owner)); };
  // Every picture whose owner starts with `prefix` (a TV that was forgotten).
  function dropAll(prefix) {
    for (const [owner, token] of [...byOwner]) if (owner.startsWith(prefix)) forget(token);
  }
  // A newer list for the TV named by `prefix`: only the pictures of `owners` stay.
  function keep(prefix, owners) {
    const stay = new Set(owners);
    for (const [owner, token] of [...byOwner]) if (owner.startsWith(prefix) && !stay.has(owner)) forget(token);
  }
  function clear() { byToken.clear(); byOwner.clear(); total = 0; }

  return { put, get, tokenOf, drop, dropAll, keep, clear, size: () => byToken.size, bytes: () => total };
}

module.exports = { createStills, MAX_ONE, MAX_COUNT, MAX_BYTES, TOKEN };
