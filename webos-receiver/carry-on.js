/* "You stopped here" (2026-12-15, mockup next/tv-next.html `carryon`). The words on the card: what, where, and when.
 * The Mac sends the offer (`lastwatched`) only for a film that can still be opened and resumed; an empty offer
 * means there is nothing to show. ES5: the TV's engine. */
(function (root) {
  'use strict';
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function clock(sec) {
    var s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return (h ? h + ':' + pad(m) : String(m)) + ':' + pad(x);
  }
  function day(t) { var d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function when(at, now) {
    var days = Math.round((day(now) - day(at)) / 864e5);
    if (days <= 0) return 'today';
    if (days === 1) return 'yesterday';
    return days + ' days ago';
  }
  function finite(v) { return typeof v === 'number' && isFinite(v); }
  /* After Resume / Start over / Play the card says it is starting until the film arrives or the Mac sends a new offer.
   * A torrent can take 15 s or more to reach the TV (2026-12-17: about 12 s on the LG), so the wait is a minute; then
   * the card comes back saying the Mac did not start it. 'gone' (2026-12-21): the film has left the Mac; the card says
   * so, without buttons, for GONE_MS, then goes. phase: undefined, 'starting', 'failed' or 'gone'. */
  var WAIT_MS = 60000, GONE_MS = 6000;
  function view(offer, now, phase) {
    var v = card(offer, now);
    if (!v) return null;
    if (phase === 'starting') v.starting = true;
    else if (phase === 'failed') v.line = 'Your Mac didn\u2019t start it \u00b7 ' + v.line;
    else if (phase === 'gone') { v.gone = true; v.line = 'No longer on your Mac'; }
    return v;
  }
  function card(offer, now) {
    /* "Up next" (mockup carrynext): the next episode after one watched to its end. Nothing of it watched: no bar. */
    if (offer && offer.kind === 'next') {
      if (typeof offer.title !== 'string' || !offer.title || !finite(offer.at)) return null;
      return { kind: 'next', title: offer.title, line: 'You finished ' + (offer.finished || 'the last episode') + ' ' + when(offer.at, now), progress: null };
    }
    if (!offer || typeof offer.title !== 'string' || !finite(offer.positionSec) || !finite(offer.durationSec) ||
        offer.durationSec <= 0 || !finite(offer.at)) return null;
    return {
      title: offer.title || 'Your last film',
      line: clock(offer.positionSec) + ' of ' + clock(offer.durationSec) + ' · ' + when(offer.at, now),
      progress: Math.min(1, Math.max(0, offer.positionSec / offer.durationSec))
    };
  }
  var api = { view: view, clock: clock, WAIT_MS: WAIT_MS, GONE_MS: GONE_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzCarryOn = api;
})(typeof window !== 'undefined' ? window : this);
