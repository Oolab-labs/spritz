(function (root) {
  'use strict';
  /* Why the Mac refused this TV (2026-12-15, mockups next-ui `removed`, `forgotten`). The Mac's auth.failed carries a
   * reason (receiver-registry.js authenticate): 'revoked' when someone chose Forget for this TV, 'unknown receiver'
   * when its list of TVs no longer has it, and a few that mean the same to a person. This says what the home screen
   * shows. Text only. Pure and ES5, tested in node. */
  function view(reason, macName) {
    var mac = typeof macName === 'string' && macName ? macName : 'Spritz';
    if (reason === 'revoked') {
      return { h1: mac + ' removed this TV',
        lede: 'Someone chose Forget for this TV under Devices in Spritz. Pair again to use it with that Mac.',
        conn: mac + ' · removed' };
    }
    return { h1: mac + ' doesn’t know this TV',
      lede: 'Its list of TVs was cleared, or Spritz was set up again. Pair again to carry on.',
      conn: mac + ' · not paired' };
  }

  var api = { view: view };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzRefusal = api;
})(typeof window !== 'undefined' ? window : this);
