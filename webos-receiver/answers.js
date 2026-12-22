(function (root) {
  'use strict';
  /* What the Mac said about a request from this TV, in words (approved mockup tv-redesign/answers, 2026-12-21). The Mac
   * sends a fixed word; the wording is the TV's. t1 is the news, t2 what to do about it. Pure and ES5, tested in node.
   *
   * SLOW_MS: when "Opening" becomes "Still opening" and Cancel appears. QUIET_MS: a Mac that has said nothing at all.
   * WORKING_MS: a Mac that was working and went quiet; it repeats itself every 20 s (a hidden window, once a minute). */
  var SLOW_MS = 15000, QUIET_MS = 60000, WORKING_MS = 130000;
  var WORDS = {
    playing: ['Your Mac is playing something else', 'Stop it there, then try again'],
    casting: ['Your Mac is playing on another screen', 'Stop it there, then try again'],
    changed: ['The episode list has changed', 'Open Episodes and pick again'],
    list: ['Your list has changed', 'Choose it again'],
    gone: ['It\u2019s no longer on your Mac', ''],
    open: ['Your Mac couldn\u2019t open it', 'Check that it plays on the Mac'],
    download: ['It couldn\u2019t be downloaded', 'Spritz on your Mac shows why'],
    prepare: ['Your Mac couldn\u2019t send it to this TV', 'Try again'],
    stopped: ['Stopped on your Mac', ''],
    replaced: ['Something else was opened on your Mac', ''],
    vpn: ['Your Mac\u2019s VPN is off', 'Torrents are blocked until it is on'],
    track: ['Couldn\u2019t change the track', 'Still playing the one you had'],
    quiet: ['Your Mac isn\u2019t answering', 'Check that Spritz is open']
  };
  /* A word from a newer Mac still says something true. */
  function words(reason) {
    var w = Object.prototype.hasOwnProperty.call(WORDS, reason) ? WORDS[reason] : ['Your Mac couldn\u2019t play it', 'Try again'];
    return { t1: w[0], t2: w[1] };
  }
  /* A failed change of audio or subtitles: a small notice, the film carries on. */
  function trackFailed(kind) {
    return { icon: 'warn', t1: 'Couldn\u2019t change the ' + (kind === 'subtitle' ? 'subtitles' : 'audio'), t2: WORDS.track[1], ms: 5000 };
  }
  var api = { words: words, trackFailed: trackFailed, SLOW_MS: SLOW_MS, QUIET_MS: QUIET_MS, WORKING_MS: WORKING_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzAnswers = api;
})(typeof window !== 'undefined' ? window : this);
