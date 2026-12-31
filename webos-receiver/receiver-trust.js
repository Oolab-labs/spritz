(function (root) {
  'use strict';

  /* Whether this television may believe the Mac it is talking to. Pure and ES5, loadable in the
   * browser (window.SpritzReceiverTrust) and in node for the tests — the same arrangement as hmac.js.
   *
   * WHY THIS EXISTS. The Mac has always made the TV prove it holds the pairing credential. Until
   * receiver 0.6.0 the TV did not ask the same of the Mac: it obeyed load/play/seek from whatever it
   * had connected to, took an unsolicited pair.accepted as a new credential, and answered any
   * auth.failed by wiping its credential and pairing again. A fake "Spritz" on the Wi-Fi could take
   * the television over with no one touching the remote. (Found in the 2026-12 security review.)
   *
   * Now the TV sends a fresh challenge with its own proof, and the Mac's auth.ok must carry
   * HMAC(token, "spritz-controller:" + challenge + ":" + nonce). The prefix keeps the two directions
   * apart: the TV's own proof, HMAC(token, nonce), can never be bounced back as the Mac's.
   *
   * NOT COVERED, stated so nobody assumes otherwise: an attacker who relays traffic between the real
   * Mac and the TV in real time (a man in the middle) passes both checks. Closing that needs an
   * encrypted, authenticated channel, which plain ws:// on a TV web app cannot provide. A TV with no
   * credential at all trusts the first Mac it pairs with — that is what pairing is. */

  var DOMAIN = 'spritz-controller:';

  /* Messages from the Mac that are part of establishing trust, and so are allowed before it exists.
   * Everything else — every instruction about playback — waits until the Mac has proved itself. */
  var HANDSHAKE = { 'hello': 1, 'auth.ok': 1, 'auth.failed': 1 };
  /* A pairing code, its refusal and the credential itself: only in answer to a request this TV made on this socket. */
  var PAIRING = { 'pair.challenge': 1, 'pair.declined': 1, 'pair.accepted': 1 };
  var COMMANDS = { 'load': 1, 'play': 1, 'pause': 1, 'seek': 1, 'stop': 1, 'subtitles': 1, 'select-track': 1, 'upnext': 1, 'download': 1, 'lastwatched': 1, 'lastframe': 1, 'laststill': 1, 'episode': 1, 'episodes': 1, 'answer': 1, 'nextbutton': 1, 'alive': 1 };

  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  function accepts(type, state) {
    var s = state || {};
    if (own(HANDSHAKE, type)) return true;
    /* A credential is accepted only in answer to a pairing request THIS TV made on THIS socket, and never by a TV
     * that already holds one: the person replaces a credential ("Pair again" forgets it first), a message does not.
     * The same goes for a code to show: an unasked one with no time left made the TV ask for another by itself. */
    if (own(PAIRING, type)) return !!s.pairRequested && !s.paired;
    if (own(COMMANDS, type)) return !!s.authed;
    return false;
  }

  /* What the TV may SAY before the Mac has proved itself: only what establishes trust. Found on the
   * LG: a position report went out right after the greeting, telling an unproven Mac which film was
   * playing and where. (The greeting's own `playing` field stays: the real Mac needs it to adopt a
   * running film after a reconnect, and it is sent to whatever answers the beacon either way.) */
  var REPORTS_BEFORE_TRUST = { 'hello': 1, 'auth': 1, 'pair.request': 1 };
  function mayReport(type, authed) { return !!authed || own(REPORTS_BEFORE_TRUST, type); }

  /* 128 bits. getRandomValues does not need a secure context (unlike crypto.subtle), so it is
   * available to this ws:// page. The fallback only exists so an engine without it still runs; its
   * weakness costs uniqueness against an attacker who can predict Math.random, nothing more. */
  function newChallenge(rand) {
    var bytes = [], i;
    var c = (typeof root !== 'undefined' && root && root.crypto) || (typeof crypto !== 'undefined' ? crypto : null);
    if (rand) bytes = rand(16);
    else if (c && typeof c.getRandomValues === 'function') {
      var a = new Uint8Array(16); c.getRandomValues(a);
      for (i = 0; i < 16; i++) bytes.push(a[i]);
    } else {
      for (i = 0; i < 16; i++) bytes.push(Math.floor(Math.random() * 256));
    }
    var out = '';
    for (i = 0; i < bytes.length; i++) out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
    return out;
  }

  function controllerProof(hmacHex, token, challenge, nonce) {
    return hmacHex(String(token), DOMAIN + String(challenge) + ':' + String(nonce));
  }

  /* Compared in full rather than with an early exit. A timing leak here would be hard to exploit over
   * Wi-Fi, but the cost of doing it properly is one loop. */
  function same(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length === 0 || a.length !== b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  }

  function verifyController(hmacHex, token, challenge, nonce, proof) {
    if (!token || !challenge || !nonce || typeof proof !== 'string') return false;
    return same(controllerProof(hmacHex, token, challenge, nonce), proof);
  }

  var api = { accepts: accepts, mayReport: mayReport, newChallenge: newChallenge, controllerProof: controllerProof,
    verifyController: verifyController, DOMAIN: DOMAIN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzReceiverTrust = api;
})(typeof window !== 'undefined' ? window : this);
