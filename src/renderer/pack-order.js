(function (root) {
  'use strict';
  // The order of the films in a torrent: by folder first, then by name, both as a person counts ("2" before "10"). By name alone, a pack with one folder per season and the same file names in
  // each ("01.mkv", "02.mkv") came out 01, 01, 02, 02 (2026-12-23). A file beside the folders comes before what is
  // inside them. With no path known, the name is the path.
  // Built once: a collator per comparison cost 25 ms against 1 ms on a 1,000-episode pack. Names keep the order the
  // file list always had; a folder is the same folder whatever its capitals.
  const names = new Intl.Collator(undefined, { numeric: true }), order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const parts = (f) => String((f && (f.path || f.name)) || '').split('/').filter(Boolean);
  function compare(a, b) {
    const x = parts(a), y = parts(b);
    for (let i = 0; i < Math.min(x.length, y.length) - 1; i++) { const c = order.compare(x[i], y[i]); if (c) return c; }
    if (x.length !== y.length) return x.length - y.length; // the same folders so far: the file lying in the upper one first
    return names.compare(x[x.length - 1] || '', y[y.length - 1] || '');
  }
  const api = { compare };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzPackOrder = api;
})(typeof window !== 'undefined' ? window : this);
