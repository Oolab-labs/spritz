(function (root) {
  'use strict';

  /* When the player says it is loading (decided 2026-12-08, D5: a spinner, then one line after 5 s).
   * Pure, so the rule is testable in node; the page polls it. ES5 on purpose: this runs on whatever
   * web engine the television ships.
   *
   * Loading means the viewer wants the film to play and the element does not have enough data to
   * keep going (readyState < HAVE_FUTURE_DATA). Not `stalled`: measured on this hardware, it fires at
   * every HLS segment boundary while the clock keeps moving. Nothing for the first 0.7 s, so a normal
   * seek or start never flashes a spinner. */
  var RING_AFTER_MS = 700, LINE_AFTER_MS = 5000;

  /* `starting`: the film is hidden while start-seek moves it off the live edge (rc.19 audit #1), so
   * the viewer is waiting even when data is buffered. */
  function loading(s) {
    return !!(s && s.wantPlay && !s.ended && (s.readyState < 3 || s.starting));
  }
  /* `since` is when loading() last became true. */
  function view(s, since, now) {
    if (!loading(s)) return 'none';
    var waited = Number(now) - Number(since);
    if (waited >= LINE_AFTER_MS) return 'ring+line';
    if (waited >= RING_AFTER_MS) return 'ring';
    return 'none';
  }

  var api = { loading: loading, view: view, RING_AFTER_MS: RING_AFTER_MS, LINE_AFTER_MS: LINE_AFTER_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzLoading = api;
})(typeof window !== 'undefined' ? window : this);
