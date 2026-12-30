'use strict';

// A Chromecast that starts the live stream, runs short within a second, and then says BUFFERING for good.
//
// Measured on an Android TV Chromecast from Windows (2026-12-30): 14 of about 40 starts and seeks of the live
// pipe. PLAYING, BUFFERING half a second later, and the clock never moved again. The connection stayed open and
// ffmpeg sat blocked with film to give, so nothing was dropped and nothing here noticed. Of three stuck starts
// a Pause and a Play got two going; the third needed the film sent again.
//
// What brings it on is a stream with sound that the TV cannot jump back in: 28 of 82 starts, and 0 of 26 of the same
// film as a finished file. A film converted as it plays has to be such a stream, so this makes the wait short.
// Every one of those stuck in the first second, where Pause and Play got 12 of 15 going, 9 of them at the second try.
// Tried on the same TV and no cure: shorter, longer and separate fragments (separate_moof), a frame per fragment, no
// edit list, stereo 48 kHz sound, holding film back first, and loading it paused.
//
// castStuckWatch() is fed every status and says what to do about it: null, 'nudge' (Pause, then Play) or
// 'resend' (a fresh stream from the same place). `quietMs` is how long film has waited without the TV taking any.
// At 0 the TV is waiting for US (a slow torrent, a slow conversion), and restarting that only makes it later.
// On a slow link it takes film in lumps: at 300 KB/s up to 10 s apart, at 1.2 MB/s up to 4 s (measured on Windows).
// A nudge it did not need costs a blink; a resend throws away what it had loaded, so that waits for longer.
const NUDGE_AFTER_MS = 5000;  // stuck this long: Pause and Play
const RESEND_AFTER_MS = 6000; // and this long after that: send the film again
const QUIET_NUDGE_MS = 2000;
const QUIET_RESEND_MS = 12000;
const START_SEC = 3;          // this near the start of a stream it is almost surely this fault: be quick, and try twice
const START_AFTER_MS = 1500;
const START_ASK_MS = 800;     // how often to ask the TV meanwhile
const START_QUIET_MS = 1000;
const MOVED_SEC = 0.5;        // a stuck clock can still twitch by a little when it is paused
const FREED_SEC = 5;          // and one that only got this far after a Pause and a Play is not free

function castStuckWatch({ now = Date.now, nudgeAfterMs = NUDGE_AFTER_MS, resendAfterMs = RESEND_AFTER_MS } = {}) {
  let at = null, since = null, nudged = null, nudges = 0, played = false; // nudged: where the clock was at the nudge
  const reset = () => { at = null; since = null; nudged = null; nudges = 0; played = false; };
  function note({ state, cur, quietMs }) {
    const t = now();
    if (state === 'IDLE') { reset(); return null; } // between streams
    if (state === 'PLAYING') played = true; // before that it is still opening the film, which may take long
    const moved = Number.isFinite(cur) && (at === null || Math.abs(cur - at) > MOVED_SEC);
    if (moved) at = cur;
    if (nudged !== null && Math.abs(at - nudged) > FREED_SEC) { nudged = null; nudges = 0; }
    const start = at !== null && at < START_SEC, last = nudges >= (start ? 2 : 1);
    // Only an unbroken wait counts: not a pause, and not a wait for data that is not there yet.
    // At the start the wait counts from the first BUFFERING, which comes while the TV is still filling up.
    const quiet = quietMs >= (start ? START_QUIET_MS : QUIET_NUDGE_MS);
    if (moved || state !== 'BUFFERING' || !played || (!quiet && !start)) since = null;
    if (state !== 'BUFFERING' || !played || ((moved || !quiet) && !start)) return null;
    if (since === null) { since = t; return null; }
    if (t - since < (last ? resendAfterMs : start ? START_AFTER_MS : nudgeAfterMs)) return null;
    if (!quiet) return null;
    if (last) {
      if (quietMs < QUIET_RESEND_MS) return null;
      reset(); return 'resend';
    }
    since = null; nudged = at || 0; nudges++;
    return 'nudge';
  }
  return { note, reset };
}

module.exports = { castStuckWatch, START_SEC, START_ASK_MS, NUDGE_AFTER_MS, RESEND_AFTER_MS };
