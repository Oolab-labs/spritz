(function (root) {
  'use strict';
  /* Remote use, reported to the Mac at most once every 30 s (2026-12-15). The Mac only needs to know someone
   * is there; a report per key would be a message per press of a held arrow. A report that could not be sent
   * (no connection yet, not paired) leaves the clock alone, so the next press tries again. */
  var EVERY_MS = 30000;
  function create(report) {
    var last = null;
    return {
      note: function (now) {
        if (last !== null && now - last < EVERY_MS) return false;
        if (!report()) return false;
        last = now; return true;
      }
    };
  }
  var api = { create: create, EVERY_MS: EVERY_MS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SpritzRemoteActivity = api;
})(this);
