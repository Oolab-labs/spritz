'use strict';

// After a Chromecast seek, the TV keeps playing (and reporting) the OLD place until the re-cast's LOAD
// replaces it, a second or two later. Those reports are "believable" (PLAYING, a real clock), so the
// status handler took them as the current position and overwrote the seek target. Every re-cast that
// keeps the current place (subtitle, audio, burn-in, subtitle sync, recovery) then started from before
// the seek. Hardware, rc.20 and again with the target merely recorded at seek time (2026-12-17): seek to
// 700 s, pick SDH 0.9 s later, and the LG restarted at 154 s / 163 s.
//
// So a seek holds its target: reports far from it are not taken as the position until the TV reports
// near the target (it got there), or the hold expires (the seek never landed; trust the TV again).
function createSeekHold({ nearSec = 10, ttlMs = 30000, now = Date.now } = {}) {
  let hold = null;
  return {
    set(t) { hold = (Number.isFinite(t) && t >= 0) ? { t, until: now() + ttlMs } : null; },
    clear() { hold = null; },
    // Should this believable report be taken as the current position?
    accept(pos) {
      if (!hold) return true;
      if (!Number.isFinite(pos)) return false;
      if (Math.abs(pos - hold.t) <= nearSec || now() > hold.until) { hold = null; return true; }
      return false;
    },
    target() { return hold ? hold.t : null; }
  };
}

module.exports = { createSeekHold };
