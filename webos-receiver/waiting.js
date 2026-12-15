(function (root) {
  'use strict';
  /* Waiting for data (2026-12-15, mockup next/tv-next.html `waitdata`, `waitstuck`). A torrent that runs out
   * mid-film showed only the spinner. The Mac now sends its download rate and sources every 2 s while a torrent
   * plays here (`download`), and this says what the card shows instead. Pure and ES5, tested in node.
   *
   * Only mid-film (the film has played once): the start screen is its own design. Only with news from the
   * last 10 s: older news may be from a Mac that has gone. A local file sends none, so nothing changes. */
  var FRESH_MS = 10000, STUCK_MS = 60000;

  function mbps(rate) { return (Math.round(rate / 100000) / 10).toFixed(1) + ' MB/s'; }

  function view(s) {
    if (!s || !s.loading || !s.playedOnce || !s.download) return null;
    var d = s.download;
    if (!(Number(s.now) - Number(d.at) <= FRESH_MS)) return null;
    if (s.zeroSince != null && Number(s.now) - Number(s.zeroSince) >= STUCK_MS) {
      return { kind: 'stuck', t1: 'Nothing has arrived for a minute',
        t2: 'No one is sharing this part of the film right now. Press Back to stop.' };
    }
    var t2 = d.rate > 0
      ? 'Downloading at ' + mbps(d.rate) + ' from ' + d.sources + (d.sources === 1 ? ' source' : ' sources')
      : 'Nothing is arriving right now';
    return { kind: 'waiting', t1: 'Waiting for more of the film', t2: t2 };
  }

  /* When the reports started saying nothing arrives; null while data flows. */
  function zeroSince(prev, download, now) {
    if (!download || download.rate > 0) return null;
    return prev == null ? now : prev;
  }

  var api = { view: view, zeroSince: zeroSince, FRESH_MS: FRESH_MS, STUCK_MS: STUCK_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzWaiting = api;
})(typeof window !== 'undefined' ? window : this);
