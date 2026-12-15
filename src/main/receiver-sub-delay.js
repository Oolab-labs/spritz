'use strict';
// Subtitle timing shared between the Mac and a Spritz Receiver (2026-12-15, follow-up to the TV's subtitle timing).
// The Mac remembers a subtitle delay per show folder (history prefs; renderer showKeyOf, local files only). A film
// sent to a TV starts with that delay, and a timing the viewer keeps on the TV is saved back to the same place.
const path = require('path');

const MAX = 30; // the Mac's own limit (renderer clampDelay)
const round = (v) => Math.round(v * 10) / 10;

// The delay to send with a LOAD, or undefined for none.
function forLoad(pref) {
  const d = pref && pref.subDelay;
  if (typeof d !== 'number' || !Number.isFinite(d) || d === 0 || Math.abs(d) > MAX) return undefined;
  return round(d);
}

// What to save for a TV's report, or null. Only for the film this Mac sent that TV, and only a local file, keyed by
// its folder as the renderer keys it.
function toSave(plan, e, localPath) {
  if (!plan || !e || plan.receiverId !== e.receiverId || plan.mediaId !== e.mediaId) return null;
  if (typeof e.sec !== 'number' || !Number.isFinite(e.sec) || Math.abs(e.sec) > MAX) return null;
  const file = localPath(plan.src);
  if (!file) return null;
  return { key: path.dirname(file), pref: { subDelay: round(e.sec) } };
}

module.exports = { forLoad, toSave, MAX };
