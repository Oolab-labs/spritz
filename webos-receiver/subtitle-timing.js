(function (root) {
  'use strict';
  /* Subtitle timing from the remote (2026-12-15, mockups next/tv-next.html `subtimingentry`, `subtiming`).
   * Positive is later. The TV draws Spritz's subtitles from cue lists it loaded itself, so it moves them itself:
   * each cue remembers where it was before any offset (`spritzBase`) and is set from that, never nudged from
   * where it is now, so going back to 0 returns every cue exactly. Pure and ES5, tested in node. */
  var STEP = 0.1, MAX = 30; // the same ±30 s as the Mac and the protocol (review 2026-12-15)

  function step(delay, dir) {
    var next = Math.round((Number(delay) || 0) * 10 + (dir > 0 ? 1 : -1)) / 10;
    return Math.max(-MAX, Math.min(MAX, next));
  }
  function number(d) {
    d = Number(d) || 0;
    return (d > 0 ? '+' : d < 0 ? '−' : '') + Math.abs(d).toFixed(1);
  }
  function label(d) { return number(d) + ' s'; }

  /* cues: an array (a snapshot: a live cue list reorders as start times change). */
  function apply(cues, delay) {
    delay = Number(delay) || 0;
    for (var i = 0; i < cues.length; i++) {
      var c = cues[i];
      if (!c.spritzBase) c.spritzBase = { s: c.startTime, e: c.endTime };
      var s = Math.max(0, c.spritzBase.s + delay), e = Math.max(s, c.spritzBase.e + delay);
      c.endTime = e; c.startTime = s;
    }
    return cues.length;
  }

  var api = { step: step, number: number, label: label, apply: apply, STEP: STEP, MAX: MAX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzSubtitleTiming = api;
})(typeof window !== 'undefined' ? window : this);
