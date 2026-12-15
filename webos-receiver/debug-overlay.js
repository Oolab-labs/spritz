(function (root) {
  'use strict';
  /* Debug overlay (2026-12-15, mockup next/tv-next.html `debug`). Hidden unless asked for: 0 pressed five times
   * within 3 s shows it, five more hide it. What it shows is only what the TV itself knows; a fact it does not
   * have is shown as missing, never guessed. Pure and ES5, tested in node. */
  var TAPS = 5, WINDOW_MS = 3000;

  function initial() { return { times: [], toggle: false }; }
  function tap(s, now) {
    var times = [];
    for (var i = 0; i < s.times.length; i++) if (now - s.times[i] <= WINDOW_MS) times.push(s.times[i]);
    times.push(now);
    if (times.length >= TAPS) return { times: [], toggle: true };
    return { times: times, toggle: false };
  }

  function thousands(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
  function num(n) { return typeof n === 'number' && isFinite(n); }

  /* [label, value, tone] rows; tone '' | 'ok' | 'w'. */
  function rows(s) {
    s = s || {};
    var out = [['Spritz Receiver', s.version || 'unknown', '']];
    var mac = [s.macName, s.macHost].filter(function (x) { return !!x; }).join(' · ');
    out.push(['Mac', mac || '—', '']);
    var url = String(s.url || '');
    out.push(['Stream', /\.m3u8(\?|$)/.test(url) ? 'HLS' : url ? 'file' : '—', '']);
    var pic = s.picture === 'hdr10' ? 'HDR10' : s.picture === 'sdr-converted' ? 'SDR (from HDR10)' : 'SDR';
    out.push(['Video', s.videoWidth && s.videoHeight ? s.videoWidth + '×' + s.videoHeight + ' · ' + pic : '—', '']);
    if (num(s.currentTime) && num(s.bufferedEnd)) {
      var ahead = Math.max(0, Math.round(s.bufferedEnd - s.currentTime));
      out.push(['Buffer ahead', ahead + ' s', ahead >= 10 ? 'ok' : 'w']);
    } else out.push(['Buffer ahead', '—', '']);
    out.push(['Dropped frames', num(s.dropped) && num(s.total) ? thousands(s.dropped) + ' of ' + thousands(s.total) : '—',
      num(s.dropped) && s.dropped > 0 ? 'w' : '']);
    if (s.download) {
      out.push(['Download', (Math.round(s.download.rate / 100000) / 10).toFixed(1) + ' MB/s · ' + s.download.sources +
        (s.download.sources === 1 ? ' source' : ' sources'), '']);
    }
    out.push(['Position', num(s.filmPos) ? s.filmPos.toFixed(1) + ' s' : '—', '']);
    return out;
  }

  var api = { initial: initial, tap: tap, rows: rows, TAPS: TAPS, WINDOW_MS: WINDOW_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzDebugOverlay = api;
})(typeof window !== 'undefined' ? window : this);
