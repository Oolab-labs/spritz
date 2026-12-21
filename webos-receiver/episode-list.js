(function (root) {
  'use strict';
  /* The Episodes sheet during a film (mockup tv-redesign/episodes, screen C; 2026-12-21). The Mac sends the list (one
   * row per file, labelled, and which is playing); this keeps the focus. It opens on the next episode, so skipping
   * ahead is Episodes then OK, and wraps at the ends. No watched marks yet. Pure ES5, tested in node. */
  var ROW = 74, LINE = 4; // as the track sheet: 74 px rows, the focus held on the fifth line

  /* opts.at 'now': open on the playing / stopped row (the Ready screen's list, mockup B) instead of the next one. */
  function open(msg, opts) {
    if (!msg || !msg.items || msg.items.length < 2 || typeof msg.now !== 'number' || msg.now < 0 || msg.now >= msg.items.length) return null;
    var heading = [msg.show, msg.season].filter(function (s) { return typeof s === 'string' && s; }).join(' \u00b7 ') || 'Episodes';
    var start = opts && opts.at === 'now' ? msg.now : Math.min(msg.now + 1, msg.items.length - 1);
    return { items: msg.items, now: msg.now, index: start, heading: heading, mediaId: msg.mediaId || null };
  }
  function move(menu, step) {
    var n = menu.items.length;
    menu.index = ((menu.index + step) % n + n) % n;
  }
  function row(menu, i) {
    var it = menu.items[i] || {};
    return { num: String(typeof it.n === 'number' && it.n >= 0 ? it.n : i + 1), label: String(it.label || ''), detail: i === menu.now ? 'Playing' : '' };
  }
  function scrollFor(menu, index) { return Math.max(0, index * ROW - LINE * ROW); }

  var api = { open: open, move: move, row: row, scrollFor: scrollFor, ROW: ROW };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzEpisodeList = api;
})(typeof window !== 'undefined' ? window : this);
