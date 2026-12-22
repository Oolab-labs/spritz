/* The words of a film on the home screen (2026-12-15; the home screen of 2026-12-22): what, when, and how much is left.
 * The Mac sends the offer (`lastwatched`) only for a film that can still be opened and resumed; an empty offer
 * means there is nothing to show. ES5: the TV's engine. */
(function (root) {
  'use strict';
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function day(t) { var d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function when(at, now) {
    var days = Math.round((day(now) - day(at)) / 864e5);
    return days <= 0 ? 'today' : days === 1 ? 'yesterday' : days < 7 ? 'on ' + DAYS[new Date(at).getDay()] : days + ' days ago';
  }
  /* What is left of the film, in whole minutes. */
  function left(sec) {
    var m = Math.round(sec / 60), h = Math.floor(m / 60);
    if (sec < 60) return 'Less than a minute left';
    return (h ? h + ' hr' + (m % 60 ? ' ' + m % 60 + ' min' : '') : m + ' min') + ' left';
  }
  function finite(v) { return typeof v === 'number' && isFinite(v); }
  /* After Resume / Start over / Play the card says it is starting until the film arrives or the Mac sends a new offer.
   * A torrent can take 15 s or more to reach the TV (2026-12-17: about 12 s on the LG), so the wait is a minute; then
   * the card comes back saying the Mac did not start it. 'gone' (2026-12-21): the film has left the Mac; the card says
   * so, without buttons, for GONE_MS, then goes. phase: undefined, 'starting', 'failed' or 'gone'. */
  var WAIT_MS = 60000, GONE_MS = 6000;
  /* The day last after a short code; before a name, which may be cut. */
  function finished(name, day) { return !name || /^S\d+E\d+$/.test(name) ? 'You finished ' + (name || 'the last episode') + ' ' + day : 'Finished ' + day + ': ' + name; }
  function view(offer, now, phase) {
    var v = card(offer, now);
    if (!v) return null;
    if (phase === 'starting') v.starting = true;
    else if (phase === 'failed') { v.failed = true; v.kicker = 'Your Mac didn\u2019t start it'; }
    else if (phase === 'gone') { v.gone = true; v.kicker = 'No longer on your Mac'; }
    return v;
  }
  /* kicker: the quiet line over the title; left: the line under it. */
  function card(offer, now) {
    if (!offer || typeof offer.title !== 'string' || !finite(offer.at)) return null;
    /* "Up next" (mockup carrynext): the next episode after one watched to its end. Nothing of it watched: no bar. */
    if (offer.kind === 'next') {
      return offer.title ? { kind: 'next', title: offer.title, kicker: 'Up next', left: finished(offer.finished, when(offer.at, now)), progress: null } : null;
    }
    if (!finite(offer.positionSec) || !finite(offer.durationSec) || offer.durationSec <= 0) return null;
    return {
      title: offer.title || 'Your last film', kicker: 'You stopped here ' + when(offer.at, now), left: left(offer.durationSec - offer.positionSec),
      progress: Math.min(1, Math.max(0, offer.positionSec / offer.durationSec))
    };
  }
  /* What a tile without a picture says: the episode of a show, else the film's name. */
  function short(title) { var m = / \u00b7 (S\d+E\d+\S*)$/i.exec(title); return m ? m[1] : ''; }
  var api = { view: view, short: short, WAIT_MS: WAIT_MS, GONE_MS: GONE_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzCarryOn = api;
})(typeof window !== 'undefined' ? window : this);
