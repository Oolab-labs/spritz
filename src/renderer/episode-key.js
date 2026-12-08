(function (root) {
  'use strict';
  // History key for one episode inside a multi-file torrent (a season pack): the magnet plus the file's
  // index in the torrent. A fragment-like suffix no magnet uses, so split() can always recover both.
  const MARK = '#spritz-file=';
  function make(src, fileIndex) { return String(src) + MARK + fileIndex; }
  function split(key) {
    const s = String(key), i = s.lastIndexOf(MARK);
    if (i < 0) return { src: s, fileIndex: null };
    const n = Number(s.slice(i + MARK.length));
    return Number.isInteger(n) && n >= 0 ? { src: s.slice(0, i), fileIndex: n } : { src: s, fileIndex: null };
  }
  const api = { make, split };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzEpisodeKey = api;
})(typeof window !== 'undefined' ? window : this);
