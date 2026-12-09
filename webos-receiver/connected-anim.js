/* The "Connected" moment (mockup 2, assessment-2026-12/tv-anim-ideas/mockups.html, approved for rc.19).
 * When the Mac proves itself the dot turns green (setConn does that), a bubble rises from it and pops, and as
 * it pops the old words fade down and the new ones ("Connected", "Ready to play") fade up. The motion itself is
 * CSS (#conn-bubble.go, .xf.out): transform and opacity only, no per-frame script. This only times the three
 * class changes and the word swap, and can be stopped where it is if the Mac drops mid-way.
 * Kept apart from index.html so the timing can be tested in Node. ES5: the LG's engine is old. */
(function (root) {
  'use strict';
  var OUT_MS = 760;      // the bubble is near the top of its rise: the old words start to fade
  var SWAP_MS = 980;     // 220 ms later, as it pops: the new words, fading back in
  var BUBBLE_MS = 1100;  // the CSS animation's length; the class is then removed so the next connection replays it

  function add(e, c) { if (e && !new RegExp('\\b' + c + '\\b').test(e.className)) e.className = (e.className ? e.className + ' ' : '') + c; }
  function remove(e, c) {
    if (e) e.className = String(e.className || '').replace(new RegExp('\\s*\\b' + c + '\\b', 'g'), '').replace(/^\s+/, '');
  }

  /* opts: { bubble, text: [elements], apply: writes the new words, reduced, skip, setTimeout, clearTimeout }.
   * Returns { cancel, running }. cancel() does not write the words: whoever cancels writes its own. */
  function play(opts) {
    var set = opts.setTimeout || function (f, ms) { return setTimeout(f, ms); };
    var clear = opts.clearTimeout || function (k) { clearTimeout(k); };
    var bubble = opts.bubble, text = opts.text || [], timers = [], live = false;
    function each(fn) { for (var i = 0; i < text.length; i++) fn(text[i]); }
    function stop() {
      for (var i = 0; i < timers.length; i++) clear(timers[i]);
      timers = []; live = false;
      remove(bubble, 'go');
      each(function (e) { remove(e, 'out'); });
    }
    var handle = { cancel: stop, running: function () { return live; } };
    if (opts.reduced || opts.skip || !bubble) { opts.apply(); return handle; }

    live = true;
    remove(bubble, 'go');
    void bubble.offsetWidth;   // restart the CSS animation even if the class was only just removed
    add(bubble, 'go');
    timers.push(set(function () { each(function (e) { add(e, 'out'); }); }, OUT_MS));
    timers.push(set(function () { opts.apply(); each(function (e) { remove(e, 'out'); }); }, SWAP_MS));
    timers.push(set(function () { timers = []; live = false; remove(bubble, 'go'); }, BUBBLE_MS));
    return handle;
  }

  var api = { play: play, OUT_MS: OUT_MS, SWAP_MS: SWAP_MS, BUBBLE_MS: BUBBLE_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzConnectedAnim = api;
})(typeof window !== 'undefined' ? window : this);
