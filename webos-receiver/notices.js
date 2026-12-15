(function (root) {
  'use strict';
  /* Small notices (2026-12-15, mockups next-ui `autoplay`, `resumefail`, `switchaudio`): what happened, in words.
   * ms 0 = stays until it is answered. Pure and ES5, tested in node. */
  function autoplayBlocked() {
    return { icon: 'play', t1: 'Press OK to play', t2: 'This TV didn’t start the film by itself.', ms: 0 };
  }
  function resumeFailed(at, fmt) {
    if (!(at >= 1)) return null;
    return { icon: 'warn', t1: 'Couldn’t resume at ' + fmt(at), t2: 'Started from the beginning instead.', ms: 8000 };
  }
  /* The caption under the loading ring. A source-audio switch reloads the stream: say so, not "Loading {file}". */
  function loadingLine(o) {
    /* true = a track with no language: "Switching to Audio 2 audio" read badly, so no name at all. */
    if (o && o.audio === true) return 'Switching audio…';
    if (o && o.audio) return 'Switching to ' + o.audio + ' audio…';
    return (o && o.started ? 'Loading ' : 'Starting ') + ((o && o.title) || '');
  }
  var api = { autoplayBlocked: autoplayBlocked, resumeFailed: resumeFailed, loadingLine: loadingLine };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzNotices = api;
})(typeof window !== 'undefined' ? window : this);
