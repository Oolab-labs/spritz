'use strict';

// A DLNA cast that starts mid-film: the TV begins at 0:00 and only gets to the start position once
// the Seek sent after Play lands (dlna.js load → seekToStart). Until then its clock is not the
// viewer's place — passing it on would overwrite Continue Watching with ~0:05 and make a Stop hand
// the Mac back near the beginning. dlnaStartGate(startSec) answers, for each position the TV reports,
// whether to believe it yet: not while the TV is still short of the start, unless 30 s have passed
// (a TV that cannot seek — the default torrent profile has no byte seeks — is then really playing
// from where it says, and the Mac must follow it).
const HOLD_MS = 30000;
const SLACK_SEC = 5; // the TV lands on a keyframe at or before the target

function dlnaStartGate(startSec, now = Date.now) {
  if (!(startSec >= 2)) return () => true;
  const until = now() + HOLD_MS;
  let reached = false;
  return (cur) => {
    if (reached) return true;
    if (cur >= startSec - SLACK_SEC || now() >= until) { reached = true; return true; }
    return false;
  };
}

module.exports = { dlnaStartGate };
