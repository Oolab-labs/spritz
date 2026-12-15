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

  /* A Mac whose discovery reply or messages speak a newer protocol than this TV (mockup next-ui `tvupdate`). The
   * link named is the Mac's own (Devices, "Show the TV installer in Finder"). */
  function tvUpdate(macName) {
    var mac = typeof macName === 'string' && macName ? macName : 'Spritz';
    return { h1: 'Update Spritz Receiver on this TV',
      lede: 'Spritz on ' + mac + ' is newer than this TV\u2019s receiver. Install the receiver from the same release: in Spritz, Devices, Show the TV installer in Finder.',
      conn: mac + ' \u00b7 newer Spritz', eyebrow: 'Almost there', tone: 'wait' };
  }
  /* A Mac at its connection limit (mockup next-ui `full`). The TV keeps trying, so it connects by itself. */
  function macFull(macName) {
    var mac = typeof macName === 'string' && macName ? macName : 'Spritz';
    return { h1: 'Spritz can\u2019t take another TV right now',
      lede: mac + ' has as many TVs and devices connected as it can take. Close Spritz Receiver on a TV you aren\u2019t using and this one connects by itself.',
      conn: mac + ' \u00b7 full', eyebrow: 'Not connected', tone: 'wait', sweep: true };
  }
  function newerProtocol(theirs, ours) { return typeof theirs === 'number' && theirs > ours; }

  /* Over a film (mockup next-ui `removedfilm`; decision 2026-12-15: the film carries on). Same headline. */
  function overFilm(reason, macName) {
    return { h1: view(reason, macName).h1, lede: 'The film keeps playing. Pair again to control it from that Mac.' };
  }

  var api = { view: view, overFilm: overFilm, tvUpdate: tvUpdate, macFull: macFull, newerProtocol: newerProtocol };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzRefusal = api;
})(typeof window !== 'undefined' ? window : this);
