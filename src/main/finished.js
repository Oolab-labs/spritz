'use strict';
// Is a film over? One rule for Continue Watching, the TV's home screen and the Resume offer (2026-12-22).
// 'known': in its credits (credits.js), or in its last 20 s. 'guess': the credits aren't known and it is in its last
// tenth, at most 5 minutes. A guess is good enough to offer the next episode and to leave Continue Watching, but it
// never takes a Resume away: the last scene may still be to come. Null: not over.
const { split } = require('../renderer/episode-key');

const END_SEC = 20, GUESS_PART = 0.1, GUESS_MAX_SEC = 300;
function finishedBy(h, creditsAt) {
  const pos = Number(h && h.pos), dur = Number(h && h.dur);
  if (!Number.isFinite(pos) || !(dur > 0)) return null;
  if (pos > dur - END_SEC) return 'known';
  if (creditsAt > 0) return pos >= creditsAt ? 'known' : null;
  return pos >= dur - Math.min(dur * GUESS_PART, GUESS_MAX_SEC) ? 'guess' : null;
}

// What Continue Watching keeps, asked newest first. A season pack's latest episode stays even when it is finished: its
// card is the only way back into the pack.
function unfinished(finishedOf) {
  const packs = new Set();
  return (h) => {
    const k = split(h.src), latest = k.fileIndex !== null && !packs.has(k.src);
    if (latest) packs.add(k.src);
    return latest || !finishedOf(h);
  };
}

module.exports = { finishedBy, unfinished };
