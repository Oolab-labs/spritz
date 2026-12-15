(function (root) {
  'use strict';
  /* Long file names (2026-12-15, mockups next-ui `long-playing`, `long-loading`). A release name has no spaces, so it
   * could only end in an ellipsis, often before its episode number. This puts a zero-width space after . _ - ] ) so the
   * name wraps where a person would cut it. Text only: the result goes to textContent. Pure and ES5, tested in node. */
  var ZWSP = '​';
  function soft(name) {
    var s = typeof name === 'string' ? name : '';
    return s.replace(/([._\-\])])(?=\S)/g, '$1' + ZWSP);
  }
  var api = { soft: soft };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzNameBreaks = api;
})(typeof window !== 'undefined' ? window : this);
