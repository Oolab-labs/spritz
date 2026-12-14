'use strict';

// An LG TV sent to its home screen mid-cast keeps answering GetTransportInfo with PLAYING while its
// position stops moving, for as long as anyone watched (cast audit 2026-12-14). No STOPPED ever comes,
// so the Mac would show "casting" with a frozen clock until the user pressed Stop.
//
// dlnaFrozenWatch() is fed every poll round (transport state + the position the TV reported) and says
// when the TV has claimed PLAYING without its clock moving for FROZEN_MS. A TV that says PAUSED_PLAYBACK
// or TRANSITIONING, or one Spritz itself paused (some keep saying PLAYING after a Pause), restarts the
// clock. The caller decides which sources to apply it to: a stalled torrent freezes the clock too.
const FROZEN_MS = 25000;

function dlnaFrozenWatch({ now = Date.now, pausedByUs = () => false, limitMs = FROZEN_MS } = {}) {
  let lastCur = null, since = now();
  return (state, cur) => {
    const t = now();
    if (state !== 'PLAYING' || pausedByUs() || !Number.isFinite(cur) || cur !== lastCur) {
      lastCur = Number.isFinite(cur) ? cur : lastCur;
      since = t;
      return false;
    }
    return t - since >= limitMs;
  };
}

module.exports = { dlnaFrozenWatch, FROZEN_MS };
