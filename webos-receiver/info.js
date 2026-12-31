/* Info on the TV (step 5 of the TV app plan, 2026-12-31; approved mockup tv-redesign/whole-app `infomenu`, `infohome`):
 * the numbers this TV already has, one a line, in the panel every other choice uses. It takes the place of the panel
 * that pressing 0 five times used to show. Only what the TV itself knows: a number it does not have is a dash in a
 * film, where the rows keep their place while they are read anew, and no row on the home screen. Never a guess.
 * No verdict, graph, waits, test or report here: those are the plan's next step.
 * Kept apart from index.html so its words can be tested in Node. ES5: the LG's engine is old. */
(function (root) {
  'use strict';
  var DASH = '\u2014', DOT = ' \u00b7 ';
  function num(n) { return typeof n === 'number' && isFinite(n); }
  function thousands(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
  function yes(v) { return v === 'probably' || v === 'maybe'; }

  /* An app's version as it is said on the wire (the Mac's receiver-protocol.js has the same rule): short, and nothing a
   * screen could not show as it is. Anything else is not shown at all. */
  var VERSION_TEXT = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,31}$/;
  function version(v) { return typeof v === 'string' && VERSION_TEXT.test(v) ? v : null; }

  /* What the TV says it can play, from what it tells the Mac (`capabilities`): its screen, the newest picture format it
   * takes, Dolby sound. Its own word, not a test: only a film that played is proof. */
  function canPlay(c) {
    var out = [];
    if (!c) return '';
    if (c.uhd === true) out.push('4K'); else if (c.uhd === false) out.push('HD');
    if (yes(c.hevc)) out.push('HEVC'); else if (yes(c.h264)) out.push('H.264');
    if (yes(c.ac3) || yes(c.eac3)) out.push('Dolby Digital');
    return out.join(DOT);
  }

  /* While a film plays: [what, number] lines.
   * s: { size: the word the player's own line has for the picture (4K, 1080p, 720p), height, picture: what the Mac said
   * it sent ('hdr10', 'sdr-converted' or nothing), currentTime and bufferedEnd on the player's own clock, dropped and
   * total frames, download: { rate (bytes a second), sources } for a film that is being downloaded }. */
  function film(s) {
    s = s || {};
    var size = s.size || (num(s.height) && s.height > 0 ? s.height + 'p' : '');
    var out = [['Picture', size ? size + DOT + (s.picture === 'hdr10' ? 'HDR10' : s.picture === 'sdr-converted' ? 'SDR, from HDR10' : 'SDR') : DASH]];
    var ahead = num(s.currentTime) && num(s.bufferedEnd) ? Math.max(0, Math.round(s.bufferedEnd - s.currentTime)) : null;
    out.push(['Ready ahead', ahead === null ? DASH : ahead < 120 ? ahead + ' s' : Math.round(ahead / 60) + ' min']);
    out.push(['Dropped frames', num(s.dropped) && num(s.total) ? thousands(s.dropped) + ' of ' + thousands(s.total) : DASH]);
    if (s.download && num(s.download.rate) && num(s.download.sources)) {
      out.push(['Download', (Math.round(s.download.rate / 100000) / 10).toFixed(1) + ' MB/s' + DOT + s.download.sources + (s.download.sources === 1 ? ' source' : ' sources')]);
    }
    return out;
  }

  /* On the home screen, with a Mac connected: the line under the title, and the lines.
   * s: { mac: its name, caps: what the TV tells the Mac it can play, tvApp: this app's version, macApp: the version the
   * Mac gave for itself }. */
  function home(s) {
    s = s || {};
    var out = [], can = canPlay(s.caps), tv = version(s.tvApp), mac = version(s.macApp);
    if (can) out.push(['TV can play', can]);
    if (tv) out.push(['TV app', tv]);
    if (mac) out.push(['Spritz on the Mac', mac]);
    return { sub: typeof s.mac === 'string' && s.mac ? 'Connected to ' + s.mac : 'Connected', rows: out };
  }

  /* The lines, drawn: what it is on the left, the number on the right (the page's `.info .v`). */
  function draw(doc, box, rows) {
    box.innerHTML = '';
    for (var i = 0; i < rows.length; i++) {
      var line = doc.createElement('div'), what = doc.createElement('span'), value = doc.createElement('b');
      line.className = 'v'; what.textContent = rows[i][0]; value.textContent = rows[i][1];
      line.appendChild(what); line.appendChild(value); box.appendChild(line);
    }
  }

  var api = { film: film, home: home, canPlay: canPlay, version: version, draw: draw };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzInfo = api;
})(typeof window !== 'undefined' ? window : this);
