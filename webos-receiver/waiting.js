(function (root) {
  'use strict';
  /* Waiting for data (2026-12-15, mockup next/tv-next.html `waitdata`, `waitstuck`). A torrent that runs out
   * mid-film showed only the spinner. The Mac now sends its download rate and sources every 2 s while a torrent
   * plays here (`download`), and this says what the card shows instead. Pure and ES5, tested in node.
   *
   * Only mid-film (the film has played once): the start screen is its own design. Only with news from the
   * last 10 s: older news may be from a Mac that has gone. A local file sends none, so nothing changes. */
  var FRESH_MS = 10000, STUCK_MS = 60000;
  /* Below this, or from no source, nothing is arriving (2026-12-21, LG): the Mac sends the torrent's average speed,
   * which tails off for a while after the last peer goes, and a few bytes a second kept restarting the minute.
   * 50 KB/s is also what the card would round to "0.0 MB/s". */
  var TRICKLE = 50000;
  function arriving(d) { return !!d && d.rate >= TRICKLE && d.sources > 0; }

  function mbps(rate) { return (Math.round(rate / 100000) / 10).toFixed(1) + ' MB/s'; }

  function view(s) {
    if (!s || !s.loading || !s.playedOnce || !s.download) return null;
    var d = s.download;
    if (!(Number(s.now) - Number(d.at) <= FRESH_MS)) return null;
    if (s.zeroSince != null && Number(s.now) - Number(s.zeroSince) >= STUCK_MS) {
      /* It asks (Keep waiting / Stop) instead of naming a key. */
      return { kind: 'stuck', ask: true, t1: 'Nothing has arrived for a minute',
        t2: 'No one is sharing this part of the film right now.' };
    }
    var t2 = arriving(d)
      ? 'Downloading at ' + mbps(d.rate) + ' from ' + d.sources + (d.sources === 1 ? ' source' : ' sources')
      : 'Nothing is arriving right now';
    return { kind: 'waiting', ask: false, t1: 'Waiting for more of the film', t2: t2 };
  }

  /* When the reports started saying nothing arrives; null while data flows. */
  function zeroSince(prev, download, now) {
    if (!download || arriving(download)) return null;
    return prev == null ? now : prev;
  }

  /* The stuck card's buttons (mockup waitstuck): 0 Keep waiting, 1 Stop. Left/Right choose, OK answers. Anything
   * else is not the card's: Back stays the two-press stop and the media keys keep working. */
  function key(name, focus) {
    if (name === 'Left') return { focus: 0 };
    if (name === 'Right') return { focus: 1 };
    if (name === 'Enter') return { choice: focus === 1 ? 'stop' : 'keep' };
    return null;
  }

  var api = { view: view, zeroSince: zeroSince, key: key, FRESH_MS: FRESH_MS, STUCK_MS: STUCK_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzWaiting = api;
})(typeof window !== 'undefined' ? window : this);
