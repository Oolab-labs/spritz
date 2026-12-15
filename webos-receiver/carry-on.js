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
  function view(offer, now) {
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
  var api = { view: view, clock: clock };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzCarryOn = api;
})(typeof window !== 'undefined' ? window : this);
