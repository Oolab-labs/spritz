(function (root) {
  'use strict';
  /* CH+ / CH− change episode during a film (2026-12-21, mockup tv-redesign/episode-keys). The first press asks the
   * Mac what is next and shows the card; a second press of the same key within 4 s of the Mac's answer plays it, so
   * a stray press never ends the film you are watching. Pure and ES5, tested in node.
   *
   * Phases: idle, asking (waiting for the Mac's answer), offered (the name is on the card), none (nothing that way),
   * starting (the Mac is switching; the card stays until the next film's `load`). */
  var OFFER_MS = 4000, NONE_MS = 3000, START_MS = 15000;
  var KEYS = { next: 'CH+', prev: 'CH\u2212' };
  var KICKER = { next: 'Next episode', prev: 'Previous episode', pick: 'Episode' };
  var NONE = { next: 'This is the last episode', prev: 'This is the first episode' };

  function create() { return { phase: 'idle', dir: null, title: '', until: 0 }; }
  function live(s, now) { return s.phase !== 'idle' && now < s.until; }

  /* What to send the Mac for a press of `dir` ('next' | 'prev'), or null. */
  function press(s, dir, now) {
    if (live(s, now) && s.dir === dir) {
      if (s.phase === 'offered') { s.phase = 'starting'; s.until = now + START_MS; return { dir: dir, go: true }; }
      if (s.phase === 'asking' || s.phase === 'starting') return null;
    }
    if (live(s, now) && s.phase === 'starting') return null;
    s.phase = 'asking'; s.dir = dir; s.title = ''; s.until = now + OFFER_MS;
    return { dir: dir, go: false };
  }

  /* The Mac's answer: { dir, title } or { dir, none: true }. Only for the question still on the card. */
  function answer(s, m, now) {
    if (!m || m.dir !== s.dir || !live(s, now)) return;
    if (s.phase === 'asking') {
      if (m.none) { s.phase = 'none'; s.until = now + NONE_MS; return; }
      if (typeof m.title === 'string' && m.title) { s.phase = 'offered'; s.title = m.title; s.until = now + OFFER_MS; }
    } else if (s.phase === 'starting' && m.none) {
      s.phase = 'none'; s.until = now + NONE_MS; // it went away between the two presses
    }
  }

  /* A row picked in the Episodes sheet (episode-list.js): straight to "Starting …" until the film arrives. */
  function start(s, title, now) { s.phase = 'starting'; s.dir = 'pick'; s.title = String(title || ''); s.until = now + START_MS; }

  /* The next film arrived: the card has done its job. */
  function loaded(s) { s.phase = 'idle'; s.until = 0; }

  function view(s, now) {
    if (!live(s, now)) { s.phase = 'idle'; return null; }
    var k = KICKER[s.dir];
    if (s.phase === 'asking') return { kind: 'asking', k: k, t: '\u2026', h: '' };
    if (s.phase === 'offered') return { kind: 'offer', k: k, t: s.title, h: 'Press ' + KEYS[s.dir] + ' again to play' };
    if (s.phase === 'starting') return { kind: 'starting', k: k, t: 'Starting ' + s.title + '\u2026', h: '' };
    if (s.phase === 'none') return { kind: 'none', k: '', t: NONE[s.dir], h: '' };
    return null;
  }

  var api = { create: create, press: press, answer: answer, start: start, loaded: loaded, view: view };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzEpisodeKeys = api;
})(typeof window !== 'undefined' ? window : this);
