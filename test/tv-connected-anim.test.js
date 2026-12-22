'use strict';
// The "Connected" moment (mockup 2 of assessment-2026-12/tv-anim-ideas/mockups.html, approved for rc.19):
// when the Mac proves itself, the amber dot turns green, a bubble rises from it and pops, and as it pops
// "Connecting…" becomes "Connected" and the heading "Ready to play". Once per connection, never on a repaint,
// never while the launch animation still hides the home screen, and not at all under reduced motion.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const css = source.slice(source.indexOf('<style>') + 7, source.indexOf('</style>')).replace(/\/\*[\s\S]*?\*\//g, '');
const A = require('../webos-receiver/connected-anim.js');

function clock() {
  let now = 0, id = 0;
  const due = [];
  return {
    set: (fn, ms) => { due.push({ id: ++id, at: now + ms, fn }); return id; },
    clear: (k) => { const i = due.findIndex((d) => d.id === k); if (i >= 0) due.splice(i, 1); },
    to(ms) {
      for (;;) {
        due.sort((a, b) => a.at - b.at);
        if (!due.length || due[0].at > ms) break;
        const d = due.shift(); now = d.at; d.fn();
      }
      now = ms;
    },
    pending: () => due.length
  };
}
const node = (id) => ({ id, className: '', textContent: '', offsetWidth: 0, style: {} });
const has = (e, c) => new RegExp('\\b' + c + '\\b').test(e.className);

// ---- the module ---------------------------------------------------------------------------------

test('the mockup timing: bubble at once, words fade at 760 ms, swap at 980 ms, bubble done by 1100 ms', () => {
  const c = clock(), bubble = node('b'), words = [node('eyebrow'), node('hint'), node('conn')];
  let applied = 0;
  A.play({ bubble, text: words, apply: () => applied++, setTimeout: c.set, clearTimeout: c.clear });
  assert.ok(has(bubble, 'go'), 'the bubble starts with the dot');
  assert.equal(applied, 0, 'the words change as the bubble pops, not before');
  c.to(759); assert.ok(words.every((w) => !has(w, 'out')));
  c.to(760); assert.ok(words.every((w) => has(w, 'out')), 'the old words fade out');
  c.to(979); assert.equal(applied, 0);
  c.to(980); assert.equal(applied, 1); assert.ok(words.every((w) => !has(w, 'out')), 'the new words fade in');
  c.to(1100); assert.equal(has(bubble, 'go'), false, 'the bubble is reset so the next connection can play it');
  c.to(5000); assert.equal(applied, 1); assert.equal(c.pending(), 0, 'nothing loops');
});

test('reduced motion (or nothing to animate) shows the end state at once', () => {
  for (const opts of [{ reduced: true }, { skip: true }, { bubble: null }]) {
    const c = clock(), bubble = node('b'), words = [node('hint')];
    let applied = 0;
    const h = A.play(Object.assign({ bubble, text: words, apply: () => applied++, setTimeout: c.set, clearTimeout: c.clear }, opts));
    assert.equal(applied, 1, JSON.stringify(opts));
    assert.equal(has(bubble, 'go'), false);
    assert.equal(c.pending(), 0);
    assert.equal(h.running(), false);
  }
});

test('cancel stops the moment where it is: no late word swap, no classes left behind', () => {
  const c = clock(), bubble = node('b'), words = [node('hint')];
  let applied = 0;
  const h = A.play({ bubble, text: words, apply: () => applied++, setTimeout: c.set, clearTimeout: c.clear });
  c.to(800);
  assert.equal(h.running(), true);
  h.cancel();
  c.to(5000);
  assert.equal(applied, 0);
  assert.equal(has(bubble, 'go'), false);
  assert.equal(has(words[0], 'out'), false);
  assert.equal(h.running(), false);
});

// ---- the page: setConn as the TV runs it ------------------------------------------------------------

function page({ launching = false, reduced = false, media = { id: null } } = {}) {
  const els = {};
  const el = (id) => (els[id] = els[id] || Object.assign(node(id), { hidden: false }));
  const c = clock();
  let plays = 0;
  const window = {
    matchMedia: (q) => ({ matches: reduced && /prefers-reduced-motion:\s*reduce/.test(q) }),
    SpritzConnectedAnim: { play: (o) => { plays++; return A.play(Object.assign({ setTimeout: c.set, clearTimeout: c.clear }, o)); } }
  };
  const ctx = { note() {}, el, media, refusal: null, window, macNameText: () => null, document: { documentElement: { className: launching ? ' launching' : '' } } };
  vm.createContext(ctx);
  const a = source.indexOf('\nvar macLinked');
  vm.runInContext(source.slice(a, source.indexOf('function onMessage(m)', a)), ctx);
  return { ctx, els, c, plays: () => plays };
}

test('page: the moment plays on the change to connected, once, and the words follow it', () => {
  const p = page();
  p.ctx.setConn(false, 'Connecting to 192.168.1.6…');
  assert.equal(p.plays(), 0, 'not on a waiting repaint');
  p.ctx.setConn(true, null);
  assert.equal(p.plays(), 1);
  assert.match(p.els.dot.className, /\bon\b/, 'the dot turns green at once');
  assert.ok(has(p.els['conn-bubble'], 'go'));
  assert.equal(p.els.conn.textContent, 'Connecting to 192.168.1.6…', 'the words wait for the pop');
  p.c.to(2000);
  assert.equal(p.els.conn.textContent, 'Connected');
  assert.equal(p.els.eyebrow.textContent, 'Connected');
  assert.equal(p.els.hint.textContent, 'Ready to play');
  p.ctx.setConn(true, null);                                      // a repeat: already connected
  assert.equal(p.plays(), 1, 'played again while already connected');
  assert.equal(has(p.els['conn-bubble'], 'go'), false);
  p.ctx.setConn(false, 'Reconnecting…');
  p.ctx.setConn(true, null);                                      // a real reconnection is a new moment
  assert.equal(p.plays(), 2);
});

test('page: a drop during the moment is not overwritten by a late "Connected"', () => {
  const p = page();
  p.ctx.setConn(false, 'Connecting…');
  p.ctx.setConn(true, null);
  p.c.to(500);
  p.ctx.setConn(false, 'Reconnecting…');
  p.c.to(3000);
  assert.equal(p.els.conn.textContent, 'Reconnecting…');
  assert.equal(p.els.hint.textContent, 'Waiting for Spritz');
  assert.equal(has(p.els['conn-bubble'], 'go'), false);
});

test('page: no moment while the launch animation hides home, during a film, or under reduced motion', () => {
  for (const opts of [{ launching: true }, { media: { id: 'film' } }, { reduced: true }]) {
    const p = page(opts);
    p.ctx.setConn(false, 'Connecting…');
    p.ctx.setConn(true, null);
    assert.equal(has(p.els['conn-bubble'], 'go'), false, JSON.stringify(opts));
    assert.equal(p.els.conn.textContent, 'Connected', 'end state at once: ' + JSON.stringify(opts));
    assert.equal(p.c.pending(), 0);
  }
});

// ---- the markup and CSS -----------------------------------------------------------------------------

test('the bubble sits on the dot, and the words it changes can fade', () => {
  assert.match(source, /<span id="dot" class="dot wait"><span id="conn-bubble" class="pop" aria-hidden="true"><\/span><\/span>/);
  assert.match(css, /#eyebrow\.out, #hint\.out, #conn\.out\s*\{\s*opacity:\s*0;\s*transform:\s*translateY\(8px\);\s*\}/);
  assert.match(source, /<script src="connected-anim\.js"><\/script>/);
});

test('motion is transform and opacity only, once, with the mockup timing and easing, and off under reduced motion', () => {
  const kf = css.slice(css.indexOf('@keyframes connpop'));
  const frames = kf.slice(0, kf.indexOf('}\n') + 1);
  assert.ok(frames.length > 20, 'connpop keyframes exist');
  for (const m of frames.matchAll(/([a-z-]+)\s*:/g)) assert.ok(['opacity', 'transform'].includes(m[1]), m[1]);
  const go = (css.match(/#conn-bubble\.go\s*\{([^}]*)\}/) || [])[1] || '';
  assert.match(go, /animation:\s*connpop 1\.1s cubic-bezier\(\.2,\s*\.8,\s*\.2,\s*1\) forwards/);
  assert.doesNotMatch(go, /infinite/);
  const xf = (css.match(/#eyebrow, #hint, #conn\s*\{([^}]*)\}/) || [])[1] || '';
  assert.match(xf, /transition:\s*opacity \.45s cubic-bezier\(\.2,\s*\.8,\s*\.2,\s*1\),\s*transform \.45s cubic-bezier\(\.2,\s*\.8,\s*\.2,\s*1\)/);
  const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce) { #conn-bubble'));
  assert.match(reduced.slice(0, 200), /animation:\s*none/);
  assert.match(reduced.slice(0, 200), /transition:\s*none/);
});
