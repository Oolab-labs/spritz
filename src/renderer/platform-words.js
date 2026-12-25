(function (root) {
  'use strict';
  /* The page was written for the Mac and says so in a few places: "this Mac", Finder, the Return key, AirPlay,
   * the Local Network permission. On Windows each of them says what is true there instead.
   *
   * The Mac's words stay where they are used, exactly as they were. This is the whole list of what Windows says
   * in their place, so the wording can be read and tested as data, and no other file decides it.
   *   left    the Mac's text, whole, as it stands in index.html, renderer.js, route-hints.js, cast-icons.js or
   *           discovery-status.js. A test finds each one there: reword the Mac's, and its Windows twin goes with it.
   *   right   the same thing on Windows. */
  var WINDOWS = {
    // The computer. Windows calls it "this PC".
    'Return to Mac': 'Return to PC',
    'Could not stop receiver; retry Return to Mac': 'Could not stop receiver; retry Return to PC',
    'Back on this Mac. ': 'Back on this PC. ',
    'If your TV can’t find this Mac, type this address on the TV: ': 'If your TV can’t find this PC, type this address on the TV: ',
    'After 3 episodes in a row with no key pressed on this Mac for 90 minutes, wait before playing the next one.':
      'After 3 episodes in a row with no key pressed on this PC for 90 minutes, wait before playing the next one.',
    'Google Cast · tracks on Mac': 'Google Cast · tracks on PC',
    'Spritz Receiver · tracks on Mac or TV': 'Spritz Receiver · tracks on PC or TV',
    'Google Cast: the Mac converts the video. Change audio and subtitles here; a change restarts the stream.':
      'Google Cast: this PC converts the video. Change audio and subtitles here; a change restarts the stream.',
    // Finder, and the key that the Mac calls Return.
    'Show the TV installer in Finder': 'Show the TV installer in File Explorer',
    'Return · Esc': 'Enter · Esc',
    // AirPlay is Apple's, and Windows has none: there the one button and its menu are Cast alone.
    'Cast / AirPlay': 'Cast',
    'Cast or AirPlay': 'Cast',
    'Cast and AirPlay': 'Cast',
    'Cast or AirPlay: the last attempt failed': 'Cast: the last attempt failed',
    'A TV is waiting to pair. Cast or AirPlay': 'A TV is waiting to pair. Cast',
    'Cast or AirPlay (searching for TVs)': 'Cast (searching for TVs)',
    // macOS keeps the permission under Local Network in System Settings. Windows Firewall asks once, the first time
    // Spritz listens, whether to allow it on private networks; refused, a TV cannot reach this PC to fetch the film.
    ': network access refused. Check Spritz’s Local Network permission, then retry.':
      ': network access refused. Allow Spritz on private networks in Windows Firewall, then retry.'
  };

  // Where the page runs: 'darwin' or 'win32', from the preload (soda.platform). Node has no soda, and the tests'
  // window has one that says nothing: both are the Mac.
  var HERE = root && root.soda && typeof root.soda.platform === 'string' ? root.soda.platform : '';

  /* The Mac's `text` as it reads on `platform`: itself on the Mac, and for anything Windows says the same way.
   * With no platform given, where the page runs. */
  function say(text, platform) {
    var p = platform === undefined ? HERE : platform;
    return p === 'win32' && Object.prototype.hasOwnProperty.call(WINDOWS, text) ? WINDOWS[text] : text;
  }

  var api = { say: say, WINDOWS: WINDOWS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzPlatformWords = api;
})(typeof window !== 'undefined' ? window : this);
