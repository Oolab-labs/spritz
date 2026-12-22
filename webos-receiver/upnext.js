/* Up Next on the TV (design A, chosen 2026-12-09; mockup assessment-2026-12/tv-upnext/mockups.html).
 * The Mac counts down; this card only shows what it is told each second and reports the remote's answer.
 * Kept apart from index.html so its wording and keys can be tested in Node. ES5: the LG's engine is old. */
(function (root) {
  'use strict';
  /* What the card says. Mirrors the Mac card word for word, including "Still watching?", which waits
   * for an answer and so has no countdown bar. */
  function view(m) {
    var still = !!m.still, seconds = m.seconds > 0 ? m.seconds : 8, left = m.left > 0 ? m.left : 0;
    return {
      kicker: still ? 'Up next · ' + (m.title || '') : 'Up next',
      name: still ? 'Still watching?' : (m.title || ''),
      detail: m.detail || '',
      primary: still ? 'Keep watching' : 'Play now · ' + left,
      secondary: still ? 'Stop' : 'Cancel',
      /* The seconds already counted, including the one on the label: 1/8 at 8, full at 1 (as on the Mac). */
      fill: still ? null : ((seconds - left + 1) / seconds * 100) + '%'
    };
  }
  /* A remote key while the card is up. focus: 0 is the primary button, 1 the secondary. */
  function key(name, focus) {
    if (name === 'Left') return { focus: 0 };
    if (name === 'Right') return { focus: 1 };
    if (name === 'Enter') return { choice: focus === 1 ? 'cancel' : 'play' };
    if (name === 'Back') return { choice: 'cancel' };
    if (name === 'Play') return { choice: 'play' }; /* the Play keys: the primary button, whichever has the focus */
    return {};
  }
  var api = { view: view, key: key };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzUpNext = api;
})(typeof window !== 'undefined' ? window : this);
