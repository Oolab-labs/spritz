(function (root) {
  'use strict';
  /* Magic Remote on the progress bar (2026-12-15, mockup next-ui `ptr-seek`). Where the pointer is, as a film time,
   * a percentage along the bar, and the difference from now. Pure and ES5, tested in node. */
  function r1(n) { return Math.round(n * 10) / 10; }
  function at(x, left, width, duration, current) {
    if (!(width > 0) || !(duration > 0) || !isFinite(duration)) return null;
    var f = Math.max(0, Math.min(1, (x - left) / width));
    var time = r1(f * duration);
    return { time: time, pct: r1(f * 100), delta: r1(time - (isFinite(current) ? current : 0)) };
  }
  /* "+11:49" ahead, "−0:40" back (a real minus sign), nothing within a second. */
  function signed(delta, fmt) {
    if (!isFinite(delta) || Math.abs(delta) < 1) return '';
    return (delta > 0 ? '+' : '−') + fmt(Math.abs(delta));
  }
  var api = { at: at, signed: signed };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzPointerSeek = api;
})(typeof window !== 'undefined' ? window : this);
