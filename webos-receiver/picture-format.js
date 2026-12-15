(function (root) {
  'use strict';
  /* Picture-format notice (2026-12-15, mockup next/tv-next.html `hdr`, `sdr`). The Mac says in the load which
   * picture it sent (`picture`): 'hdr10' when it kept HDR, 'sdr-converted' when it turned an HDR film into SDR.
   * A plain SDR film (or an older Mac) sends nothing and gets no notice. Shown for 3 s when the film first
   * starts. Pure and ES5, tested in node. */
  var SHOW_MS = 3000;

  /* A scope 4K film is 3840x1606: judge by either side. */
  function is4k(w, h) { return Number(w) >= 3000 || Number(h) >= 2000; }

  /* parts: [text, bold] pairs, so the page builds them with textContent only. */
  function view(picture, height, width) {
    if (picture === 'hdr10') {
      return { badge: 'HDR10', sdr: false,
        parts: is4k(width, height) || Number(height) >= 1500 ? [['4K', true], [' · as recorded', false]] : [['as recorded', false]] };
    }
    if (picture === 'sdr-converted') {
      return { badge: 'SDR', sdr: true, parts: [['This film is ', false], ['HDR10', true], ['; it’s being shown in SDR', false]] };
    }
    return null;
  }

  var api = { view: view, is4k: is4k, SHOW_MS: SHOW_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzPictureFormat = api;
})(typeof window !== 'undefined' ? window : this);
