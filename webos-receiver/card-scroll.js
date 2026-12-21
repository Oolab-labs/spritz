(function (root) {
  'use strict';
  /* A player card's list (mockup tv-redesign/up-to-par, "subtitles"): as tall as its rows up to `max`, then it scrolls
   * with the row in hand in the middle, and stops at both ends so no empty space shows. Worked out from the row heights,
   * not measured: no layout read per key press on the TV. Pure ES5, tested in node. */
  function view(heights, index, max) {
    var total = 0, top = 0, i;
    for (i = 0; i < heights.length; i++) { if (i === index) top = total; total += heights[i]; }
    var height = Math.min(total, max), room = total - height;
    var scroll = Math.max(0, Math.min(room, Math.round(top + (heights[index] || 0) / 2 - height / 2)));
    var mark = room > 0 ? Math.max(48, Math.round(height * height / total)) : 0;
    return { height: height, scroll: scroll, up: scroll > 0, down: scroll < room,
      thumb: room > 0 ? { top: Math.round((height - mark) * scroll / room), height: mark } : null };
  }
  var api = { view: view };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzCardScroll = api;
})(typeof window !== 'undefined' ? window : this);
