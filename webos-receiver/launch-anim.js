(function (root) {
  'use strict';
  /* The launch animation (concept A, "Rise", chosen 2026-12-09 from assessment-2026-12/tv-launch-anim).
   * The webOS splash is a flat fill of the page ground; the app then draws the mark's three bubbles itself,
   * sharp at the size they are shown: they rise from below the screen on a gentle sway, wobble as they settle
   * into the mark at the centre, then glide to the Ready screen's 56px mark slot, which takes over; the home
   * screen, wordmark and text fade in. Once per launch; a remote key or a cast skips to the end.
   *
   * frame(t) is pure (no DOM) so the choreography is unit-tested in node; play() is the browser runner.
   * Positions are in the page's 1920x1080 design space. ES5: this runs on the TV's web engine. */
  var W = 1920, H = 1080;
  var LAYOUT = [[178, 205, 133], [363, 99, 49], [373, 368, 95]]; // bubbles.js mark(), crisp branch, 512 box
  var BIG = 380;                                                 // the mark at the centre, px
  var CENTER = { x: W / 2 - BIG / 2, y: H / 2 - BIG / 2 - 30 };
  var SLOT = { x: 128, y: 88, size: 56 };                        // .brand: left var(--safe), top 88px; --m:56px
  var RISE = [[0.05, 0.00], [0.05, 0.16], [0.05, 0.08]];         // per bubble: start, stagger
  var SETTLE = 1.05, GLIDE = [1.30, 1.95], DURATION = 2.35;

  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function seg(t, a, b) { return clamp((t - a) / (b - a)); }
  function easeOut(p) { return 1 - Math.pow(1 - p, 3); }
  function easeInOut(p) { return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; }
  function lerp(a, b, p) { return a + (b - a) * p; }
  function place(i, ox, oy, size) { var k = size / 512, b = LAYOUT[i]; return { x: ox + b[0] * k, y: oy + b[1] * k, r: b[2] * k }; }

  function frame(t) {
    var out = { bubbles: [], mark: 0, home: 0, word: 0, text: 0, wordX: -14, textY: 16, done: t >= DURATION };
    var i, q;
    if (t < GLIDE[0]) {
      for (i = 0; i < 3; i++) {
        var s = RISE[i][0] + RISE[i][1], p = easeOut(seg(t, s, SETTLE + RISE[i][1] * 0.5));
        q = place(i, CENTER.x, CENTER.y, BIG);
        var w = seg(t, 0.75 + RISE[i][1], 1.35 + RISE[i][1]), amp = w > 0 ? 0.06 * Math.exp(-5 * w) : 0, ph = Math.sin(w * 22);
        out.bubbles.push({ i: i, x: q.x + Math.sin((t + i) * 4.2) * 22 * (1 - p), y: lerp(H + 160 + i * 60, q.y, p), r: q.r,
          alpha: seg(t, s, s + 0.25), sx: 1 + amp * ph, sy: 1 - amp * ph });
      }
    } else {
      var g = easeInOut(seg(t, GLIDE[0], GLIDE[1]));
      var ox = lerp(CENTER.x, SLOT.x, g), oy = lerp(CENTER.y, SLOT.y, g), size = lerp(BIG, SLOT.size, g);
      if (t < GLIDE[1]) for (i = 0; i < 3; i++) { q = place(i, ox, oy, size); out.bubbles.push({ i: i, x: q.x, y: q.y, r: q.r, alpha: 1, sx: 1, sy: 1 }); }
      out.mark = t >= GLIDE[1] ? 1 : clamp((g - 0.92) / 0.08); // hand-off to the page's own 56px mark
    }
    out.home = easeOut(seg(t, 1.25, 1.90));
    out.word = easeOut(seg(t, 1.80, 2.30)); out.wordX = lerp(-14, 0, out.word);
    out.text = easeOut(seg(t, 1.92, DURATION)); out.textY = lerp(16, 0, out.text);
    if (out.done) { out.bubbles = []; out.mark = out.home = out.word = out.text = 1; out.wordX = out.textY = 0; }
    return out;
  }

  /* Browser runner. opts: { home, mark, word, text: [elements], bubbles: SpritzBubbles }.
   * The page must already hide #home under html.launching (CSS), so nothing flashes before frame one. */
  function play(opts) {
    var doc = root.document, body = doc.body, stopped = false, start = null, safety = null;
    var scale = (root.innerWidth || W) / W, dpr = root.devicePixelRatio || 1;
    var cv = doc.createElement('canvas');
    cv.width = Math.round(W * scale * dpr); cv.height = Math.round(H * scale * dpr);
    cv.style.cssText = 'position:fixed;left:0;top:0;width:' + W * scale + 'px;height:' + H * scale + 'px;z-index:50;pointer-events:none';
    var ctx = cv.getContext && cv.getContext('2d');
    var all = [opts.home, opts.mark, opts.word].concat(opts.text || []);

    function finish() {
      if (stopped) return;
      stopped = true;
      if (safety) clearTimeout(safety);
      if (cv.parentNode) cv.parentNode.removeChild(cv);
      all.forEach(function (e) { if (e) { e.style.opacity = ''; e.style.transform = ''; } });
      var h = doc.documentElement; h.className = h.className.replace(/\blaunching\b/g, '').replace(/\s+/g, ' ').replace(/^ | $/g, '');
    }
    if (!ctx || !opts.bubbles) { finish(); return { skip: finish, running: function () { return false; } }; }

    // Each bubble drawn once, at the largest size it is shown, in device pixels: moving and scaling down only.
    var sprites = LAYOUT.map(function (b) {
      var R = b[2] * BIG / 512 * scale * dpr, pad = Math.ceil(R * 0.25), S = Math.ceil(R * 2 + pad * 2), c = doc.createElement('canvas');
      c.width = c.height = S; opts.bubbles.crispBubble(c.getContext('2d'), S / 2, S / 2, R);
      return { c: c, R: R, S: S };
    });
    function apply(f) {
      if (opts.home) opts.home.style.opacity = String(f.home);
      if (opts.mark) opts.mark.style.opacity = String(f.mark);
      if (opts.word) { opts.word.style.opacity = String(f.word); opts.word.style.transform = 'translateX(' + f.wordX + 'px)'; }
      (opts.text || []).forEach(function (e) { if (e) { e.style.opacity = String(f.text); e.style.transform = 'translateY(' + f.textY + 'px)'; } });
    }
    function draw(f) {
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
      var k = scale * dpr;
      f.bubbles.forEach(function (b) {
        if (b.alpha <= 0) return;
        var sp = sprites[b.i], d = sp.S * (b.r * k / sp.R);
        ctx.globalAlpha = b.alpha;
        ctx.setTransform(b.sx, 0, 0, b.sy, b.x * k, b.y * k);
        ctx.drawImage(sp.c, -d / 2, -d / 2, d, d);
      });
      ctx.globalAlpha = 1;
    }
    function tick(now) {
      if (stopped) return;
      try {
        if (start === null) start = now;
        var f = frame((now - start) / 1000);
        draw(f); apply(f);
        if (f.done) finish(); else root.requestAnimationFrame(tick);
      } catch (e) { finish(); }
    }
    body.appendChild(cv);
    apply(frame(0));
    safety = setTimeout(finish, (DURATION + 1.5) * 1000); // a stalled frame clock must never leave the screen hidden
    root.requestAnimationFrame(tick);
    return { skip: finish, running: function () { return !stopped; } };
  }

  var api = { frame: frame, play: play, DURATION: DURATION, GLIDE: GLIDE, BIG: BIG, CENTER: CENTER, SLOT: SLOT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzLaunch = api;
})(typeof window !== 'undefined' ? window : this);
