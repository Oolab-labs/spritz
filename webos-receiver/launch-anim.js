(function (root) {
  'use strict';
  /* The launch animation: variant A, "Text first" (assessment-2026-12/tv-redesign/launch-home, chosen 2026-12-21;
   * it replaces 2026-12-09's 2.35 s "Rise", whose centre-stage moment kept the Ready screen and the "You stopped
   * here" card unreadable and swallowed the first remote press). The webOS splash is a flat fill of the page ground;
   * the Ready screen is readable from the first frame, and only the mark's three bubbles move: they rise from below
   * the screen straight into the 56px mark slot in 0.8 s, which then takes over. Once per launch; a cast skips it,
   * and a remote key skips it and still acts.
   *
   * frame(t) is pure (no DOM) so the choreography is unit-tested in node; play() is the browser runner.
   * Positions are in the page's 1920x1080 design space. ES5: this runs on the TV's web engine. */
  var W = 1920, H = 1080;
  var LAYOUT = [[178, 205, 133], [363, 99, 49], [373, 368, 95]]; // bubbles.js mark(), crisp branch, 512 box
  var SLOT = { x: 128, y: 88, size: 56 };                        // .brand: left var(--safe), top 88px; --m:56px
  var STAGGER = [0.00, 0.10, 0.05], RISE = 0.62, DURATION = 0.8;

  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function seg(t, a, b) { return clamp((t - a) / (b - a)); }
  function easeOut(p) { return 1 - Math.pow(1 - p, 3); }
  function lerp(a, b, p) { return a + (b - a) * p; }
  function place(i, ox, oy, size) { var k = size / 512, b = LAYOUT[i]; return { x: ox + b[0] * k, y: oy + b[1] * k, r: b[2] * k }; }

  function frame(t) {
    var done = t >= DURATION;
    var out = { bubbles: [], mark: done ? 1 : clamp((t - 0.72) / 0.08), word: 1, text: 1, wordX: 0, textY: 0, done: done };
    if (done) return out;
    for (var i = 0; i < 3; i++) {
      var s = STAGGER[i], p = easeOut(seg(t, s, s + RISE)), q = place(i, SLOT.x, SLOT.y, SLOT.size);
      out.bubbles.push({ i: i, x: q.x + Math.sin((t + i) * 6) * 10 * (1 - p), y: lerp(H + 40 + i * 40, q.y, p), r: q.r,
        alpha: seg(t, s, s + 0.12), sx: 1, sy: 1 });
    }
    return out;
  }

  /* Browser runner. opts: { mark, bubbles: SpritzBubbles }. The page hides the mark under html.launching (CSS) so
   * it does not show before the bubbles land in it; everything else is already on screen. */
  function play(opts) {
    /* Measured on the LG (2026-12-09): a full-screen canvas redrawn each frame is 3840x2160 there (dpr 2) and
     * ran at ~23 fps with 280 ms stalls. So each bubble is its own small canvas, drawn once, and frames only
     * change CSS transform and opacity, which the compositor applies without repainting. */
    var doc = root.document, body = doc.body, stopped = false, start = null, safety = null;
    var scale = (root.innerWidth || W) / W, dpr = root.devicePixelRatio || 1;
    var layer = doc.createElement('div');
    layer.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:50;pointer-events:none';
    var all = [opts.mark];

    function finish() {
      if (stopped) return;
      stopped = true;
      if (safety) clearTimeout(safety);
      if (layer.parentNode) layer.parentNode.removeChild(layer);
      all.forEach(function (e) { if (e) { e.style.opacity = ''; e.style.transform = ''; e.style.willChange = ''; } });
      var h = doc.documentElement; h.className = h.className.replace(/\blaunching\b/g, '').replace(/\s+/g, ' ').replace(/^ | $/g, '');
    }
    var probe = doc.createElement('canvas');
    if (!probe.getContext || !probe.getContext('2d') || !opts.bubbles) { finish(); return { skip: finish, running: function () { return false; } }; }

    // Each bubble drawn once, in device pixels, at the size it is shown (the mark's); frames only move it.
    var sprites = LAYOUT.map(function (b) {
      var Rcss = b[2] * SLOT.size / 512 * scale, R = Rcss * dpr, pad = Math.ceil(R * 0.25), S = Math.ceil(R * 2 + pad * 2);
      var c = doc.createElement('canvas'), css = S / dpr;
      c.width = c.height = S; opts.bubbles.crispBubble(c.getContext('2d'), S / 2, S / 2, R);
      c.style.cssText = 'position:absolute;left:0;top:0;width:' + css + 'px;height:' + css + 'px;opacity:0;will-change:transform,opacity;transform-origin:50% 50%';
      layer.appendChild(c);
      return { c: c, Rcss: Rcss, css: css };
    });
    all.forEach(function (e) { if (e) e.style.willChange = 'opacity, transform'; });
    function apply(f) {
      var seen = [false, false, false];
      f.bubbles.forEach(function (b) {
        var sp = sprites[b.i], k = b.r * scale / sp.Rcss;
        seen[b.i] = true;
        sp.c.style.opacity = String(b.alpha);
        sp.c.style.transform = 'translate3d(' + (b.x * scale - sp.css / 2) + 'px,' + (b.y * scale - sp.css / 2) + 'px,0) scale(' + k * b.sx + ',' + k * b.sy + ')';
      });
      sprites.forEach(function (sp, i) { if (!seen[i]) sp.c.style.opacity = '0'; });
      if (opts.mark) opts.mark.style.opacity = String(f.mark);
    }
    function tick(now) {
      if (stopped) return;
      try {
        if (start === null) start = now;
        var f = frame((now - start) / 1000);
        apply(f);
        if (f.done) finish(); else root.requestAnimationFrame(tick);
      } catch (e) { finish(); }
    }
    body.appendChild(layer);
    apply(frame(0));
    safety = setTimeout(finish, (DURATION + 1.5) * 1000); // a stalled frame clock must never leave the mark hidden
    root.requestAnimationFrame(tick);
    return { skip: finish, running: function () { return !stopped; } };
  }

  var api = { frame: frame, play: play, DURATION: DURATION, SLOT: SLOT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzLaunch = api;
})(typeof window !== 'undefined' ? window : this);
