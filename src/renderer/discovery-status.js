(function (root) {
  'use strict';
  // What the refused-access line tells the person to check is the Mac's; Windows has its own (platform-words.js).
  var W = (typeof module !== 'undefined' && module.exports) ? require('./platform-words') : root.SpritzPlatformWords;
  // `platform`: 'win32' or not. Left out, it is where the page runs.
  function describe(state, route, platform) {
    var name = route === 'cast' ? 'Google Cast' : 'DLNA';
    if (!state || state.phase === 'idle') return name + ': waiting to search';
    if (state.found) return name + ': ' + state.found + (state.found === 1 ? ' TV found' : ' TVs found');
    if (state.phase === 'searching') return name + ': searching…';
    if (state.errors && (state.errors.EACCES || state.errors.EPERM)) return name + W.say(': network access refused. Check Spritz’s Local Network permission, then retry.', platform);
    if (route === 'dlna' && state.nonRenderers) return name + ': devices replied, but none offered video playback.';
    if (route === 'dlna' && state.cachedFailures) return name + ': saved TV addresses did not respond. Wake the TV and retry.';
    return name + ': no TVs replied. Check the TV is awake and on the same network, then retry.';
  }
  var api = { describe: describe };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzDiscoveryStatus = api;
})(typeof window !== 'undefined' ? window : this);
