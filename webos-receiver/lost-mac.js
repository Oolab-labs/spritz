(function (root) {
  'use strict';
  /* The Mac fell silent mid-film and the film ran dry (2026-12-30, approved picture tv-redesign/polish-round `lost`).
   * The film is fine and is waited for: this is what the TV says meanwhile, and when it stops waiting. Pure and ES5,
   * tested in node.
   *
   * A Mac that CLOSED the line is another matter (Spritz was quit): that keeps "Spritz stopped … Play it again".
   *
   * ASK_AGAIN_MS: Keep waiting takes the question away for this long. NO_FILM_MS: the Mac is back and has proved
   * itself, and still no film has come: it is not sending one, so the TV says what it always said. */
  var ASK_AGAIN_MS = 60000, NO_FILM_MS = 10000;

  /* lost: { askAt: when it asks again (0: now), backAt: when the Mac proved itself again, or null }. */
  function asks(lost, now) { return !!lost && Number(now) >= Number(lost.askAt || 0); }
  function card(mac, lost, now) {
    return { mark: 'warn', t: (mac || 'Your Mac') + ' isn\u2019t answering',
      h: 'Wake it and check that Spritz is open. The film carries on when it\u2019s back.',
      ask: asks(lost, now) ? ['wait-keep', 'wait-stop'] : [], still: true };
  }
  /* Keep waiting, and Back: the question goes for a minute. Back when it is not asking: it asks again. */
  function keep(lost, now) { return asks(lost, now) ? Number(now) + ASK_AGAIN_MS : 0; }
  function gaveUp(lost, now) { return !!lost && lost.backAt != null && Number(now) - Number(lost.backAt) >= NO_FILM_MS; }

  var api = { card: card, asks: asks, keep: keep, gaveUp: gaveUp, ASK_AGAIN_MS: ASK_AGAIN_MS, NO_FILM_MS: NO_FILM_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzLostMac = api;
})(typeof window !== 'undefined' ? window : this);
