/* global require */
(function (root) {
  'use strict';
  /* CH+ / CH− change episode during a film (2026-12-21, mockup tv-redesign/episode-keys). The first press asks the
   * Mac what is next and shows the card; a second press of the same key within 4 s of the Mac's answer plays it, so
   * a stray press never ends the film you are watching. Pure and ES5, tested in node.
   *
   * Phases: idle, asking (waiting for the Mac's answer), offered (the name is on the card), none (nothing that way),
   * starting (the Mac is switching; the card stays until the next film's `load`), failed (it said no, or why not).
   *
   * A Mac that answers requests (answers.js) gets a numbered one: track(). Then its word ends the wait, not START_MS. */
  var A = typeof module !== 'undefined' && module.exports ? require('./answers') : root.SpritzAnswers;
  var FAILED_MS = 8000;
  var OFFER_MS = 4000, NONE_MS = 3000, START_MS = 15000;
  var KEYS = { next: 'CH+', prev: 'CH\u2212' };
  var ASKING = { next: 'Next episode', prev: 'Previous episode' }, OFFER = { next: 'Next: ', prev: 'Previous: ' };
  var NONE = { next: 'This is the last episode', prev: 'This is the first episode' };

  function create() { return { phase: 'idle', dir: null, title: '', until: 0, req: null, asked: 0, quiet: false, why: null }; }
  function live(s, now) { return s.phase !== 'idle' && now < s.until; }

  /* What to send the Mac for a press of `dir` ('next' | 'prev'), or null. */
  function press(s, dir, now) {
    if (live(s, now) && s.dir === dir) {
      if (s.phase === 'offered') { s.req = null; s.quiet = false; s.phase = 'starting'; s.until = now + START_MS; return { dir: dir, go: true }; }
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
  function start(s, title, now) { s.req = null; s.quiet = false; s.phase = 'starting'; s.dir = 'pick'; s.title = String(title || ''); s.until = now + START_MS; }

  /* The request just sent has this number. quiet (Play on Up next, which has its own screen): no card unless slow. */
  function track(s, req, now, quiet) { s.req = req; s.asked = now; s.quiet = !!quiet; s.until = now + A.QUIET_MS; }
  function fail(s, reason, now) { s.phase = 'failed'; s.why = A.words(reason); s.until = now + FAILED_MS; }
  /* The Mac on that request: { req, state, reason }. */
  function progress(s, m, now) {
    if (s.phase !== 'starting' || s.req === null || m.req !== s.req) return;
    if (m.state === 'working') s.until = now + A.WORKING_MS;
    else fail(s, m.reason, now);
  }

  /* The next film arrived: the card has done its job. */
  function loaded(s) { s.phase = 'idle'; s.until = 0; s.req = null; }
  /* When the card next changes by itself, or 0 when it is down. */
  function wake(s, now) {
    if (!live(s, now)) return 0;
    var slowAt = s.asked + A.SLOW_MS;
    return (s.phase === 'starting' && s.req !== null && now < slowAt ? slowAt : s.until) - now;
  }

  function view(s, now) {
    if (s.phase === 'starting' && s.req !== null && now >= s.until) fail(s, 'quiet', now);
    if (!live(s, now)) { s.phase = 'idle'; return null; }
    if (s.phase === 'asking') return { kind: 'asking', t: ASKING[s.dir] + '\u2026', h: '' };
    if (s.phase === 'offered') return { kind: 'offer', t: OFFER[s.dir] + s.title, h: 'Press ' + KEYS[s.dir] + ' again to play' };
    if (s.phase === 'failed') return { kind: 'failed', t: (s.title || 'The episode') + ' didn\u2019t start', h: s.why.t1 };
    if (s.phase === 'starting' && s.req !== null) {
      var slow = now - s.asked >= A.SLOW_MS;
      if (s.quiet && !slow) return null;
      return { kind: 'starting', t: s.title, h: slow ? 'Still opening. Slow downloads can take a minute or more' : 'Opening on your Mac\u2026', cancel: slow };
    }
    if (s.phase === 'starting') return { kind: 'starting', t: 'Starting ' + s.title + '\u2026', h: '' };
    if (s.phase === 'none') return { kind: 'none', t: NONE[s.dir], h: '' };
    return null;
  }

  var api = { create: create, press: press, answer: answer, start: start, track: track, progress: progress, loaded: loaded, wake: wake, view: view, FAILED_MS: FAILED_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzEpisodeKeys = api;
})(typeof window !== 'undefined' ? window : this);
