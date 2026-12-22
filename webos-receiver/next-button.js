(function (root) {
  'use strict';
  /* The Next episode button (2026-12-22, mockup next-episode-button): up from the start of the credits. The Mac sends
   * the second in advance and this TV's own clock shows it, so a slow network cannot delay it. Pure and ES5. */
  var READY_MS = 1000; /* as long as its fade in the page's CSS: until it is fully there, OK still pauses */

  /* word: the Mac's latest, about one film. away: the title it was put away for, or null. since: up from when, or 0. */
  function create() { return { word: null, away: null, since: 0 }; }

  /* { mediaId, sec, title, queue }: from `sec` of that film the next one is offered. { mediaId, none: true }: nothing
   * follows. It may arrive before its film. */
  function hear(s, m) {
    if (!m.none) s.word = { id: m.mediaId, sec: m.sec, title: m.title || '', queue: !!m.queue };
    else if (s.word && s.word.id === m.mediaId) s.word = null;
  }
  function forget(s) { s.word = null; s.away = null; s.since = 0; }
  /* By title: a change of audio sends the same episode again under a new id, and it has to stay away then too. */
  function putAway(s, title) { s.away = title; }

  /* film: { id, title, at (seconds), alone (it runs, and nothing else has the screen or the remote) }. The button's
   * words, or null while it is not up. */
  function view(s, film, now) {
    if (s.away !== film.title) s.away = null; /* another film has its own */
    var w = s.word;
    if (!w || !film.id || w.id !== film.id || s.away !== null || !film.alone || !(film.at >= w.sec)) { s.since = 0; return null; }
    if (!s.since) s.since = now;
    return w.queue ? 'Play next' : 'Next episode';
  }
  function ready(s, now) { return s.since > 0 && now - s.since >= READY_MS; }

  var api = { create: create, hear: hear, forget: forget, putAway: putAway, view: view, ready: ready };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzNextButton = api;
})(typeof window !== 'undefined' ? window : this);
