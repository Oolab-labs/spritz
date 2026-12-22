'use strict';
// Up Next motion on the TV (mockup assessment-2026-12/tv-anim-ideas/mockups.html, section 3, approved for rc.19).
// The card rises in once when it first appears (not on each 1 s update from the Mac). On Play now it lifts away
// towards the top-left, and when the next film's load starts its title settles there. Cancel/Back hides the card
// as before, with no lift. Reduced motion shows each end state at once.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

function tv({ reduced = false } = {}) {
  const doc = { activeElement: null };
  const els = {};
  const el = (id) => els[id] || (els[id] = (() => {
    const set = new Set(), adds = [];
    return { id, textContent: '', hidden: id === 'upnext', style: {}, adds,
      classList: { add(c) { adds.push(c); set.add(c); }, remove(c) { set.delete(c); }, contains: (c) => set.has(c) },
      focus() { doc.activeElement = this; }, blur() { if (doc.activeElement === this) doc.activeElement = null; },
      addEventListener() {} };
  })());
  let now = 0; const timers = []; const sent = [];
  const ctx = {
    document: doc, el, SpritzUpNext: require('../webos-receiver/upnext.js'), media: { id: 'film', title: 'Show S01E01' },
    hideUi() {}, send: (type, body) => sent.push([type, body]),
    window: { matchMedia: (q) => ({ matches: reduced && /prefers-reduced-motion:\s*reduce/.test(q) }) },
    Date: { now: () => now },
    setTimeout(fn, ms) { timers.push({ fn, at: now + ms }); return timers.length; }, clearTimeout(i) { if (timers[i - 1]) timers[i - 1].fn = null; },
  };
  ctx.macAnswers = false; // an older Mac: no request numbers
  vm.createContext(ctx);
  const start = source.indexOf('/* Up Next (design A). The Mac holds');
  vm.runInContext(source.slice(start, source.indexOf('\nfunction stop() {', start)), ctx);
  const advance = (ms) => { now += ms; for (const t of timers) if (t.fn && t.at <= now) { const f = t.fn; t.fn = null; f(); } };
  const tick = (left) => ctx.showUpNext({ title: 'Show S01E02', detail: 'Next in this folder', left, seconds: 8, still: false });
  return { ctx, el, advance, tick, sent, card: el('upnext'), now: el('nowtitle') };
}
const count = (arr, c) => arr.filter((x) => x === c).length;

test('the card rises in once when it first appears, not on each second the Mac sends', () => {
  const t = tv();
  t.tick(8);
  assert.equal(t.card.hidden, false);
  assert.ok(t.card.classList.contains('in'), 'entrance runs on the first message');
  for (let left = 7; left >= 2; left--) { t.advance(1000); t.tick(left); }
  assert.equal(count(t.card.adds, 'in'), 1, 'the entrance is not restarted by the countdown');
});

test('Play now from the Mac (close) lifts the card away, then hides it; the next load settles the title top-left', () => {
  const t = tv();
  t.tick(8); t.advance(1000); t.tick(7);
  t.ctx.showUpNext({ close: true });
  assert.ok(t.card.classList.contains('out'), 'lift-away starts');
  assert.equal(t.card.classList.contains('in'), false);
  assert.equal(t.card.hidden, false, 'still on screen while it lifts');
  assert.equal(t.ctx.upNextUp, false, 'the remote no longer answers the card');
  t.advance(250);
  assert.equal(t.ctx.upNextLoadStarts('Show S01E02'), true, 'a hand-off');
  assert.equal(t.el('nowtitle-name').textContent, 'Show S01E02');
  assert.ok(t.now.classList.contains('in'), 'title settles');
  t.advance(250);
  assert.equal(t.card.hidden, true, 'card gone once the lift is done');
  assert.equal(t.card.classList.contains('out'), false);
  t.advance(2400);
  assert.equal(t.now.classList.contains('in'), false, 'the title leaves again; it does not stay');
  assert.equal(count(t.now.adds, 'in'), 1, 'plays once');
  assert.equal(t.ctx.upNextLoadStarts('Show S01E03'), false, 'a later load is not a hand-off');
});

test('a load that arrives at once still lets the lift get a quarter second ahead of the title, as in the mockup', () => {
  const t = tv();
  t.tick(8);
  t.ctx.showUpNext({ close: true });
  assert.equal(t.ctx.upNextLoadStarts('Show S01E02'), true);
  assert.equal(t.now.classList.contains('in'), false);
  t.advance(250);
  assert.ok(t.now.classList.contains('in'));
});

test('Play now on the remote lifts the card away too, and answers the Mac', () => {
  const t = tv();
  t.tick(8);
  t.ctx.answerUpNext('play');
  assert.ok(t.card.classList.contains('out'));
  assert.deepEqual(JSON.parse(JSON.stringify(t.sent)), [['upnext', { choice: 'play' }]]);
  t.ctx.showUpNext({ close: true }); // the Mac's close arrives after; nothing more happens
  assert.equal(count(t.card.adds, 'out'), 1);
});

test('Cancel and Back keep their behaviour: the card goes at once, no lift, no title', () => {
  const t = tv();
  t.tick(8);
  t.ctx.answerUpNext('cancel');
  assert.equal(t.card.hidden, true);
  assert.equal(count(t.card.adds, 'out'), 0);
  assert.equal(t.ctx.upNextLoadStarts('Something else'), false);
  assert.equal(count(t.now.adds, 'in'), 0);
});

test('a card that comes back after a lift rises in again, without the lift class', () => {
  const t = tv();
  t.tick(8);
  t.ctx.showUpNext({ close: true });
  t.advance(100);
  t.tick(8);
  assert.equal(t.card.classList.contains('out'), false);
  assert.ok(t.card.classList.contains('in'));
  assert.equal(t.card.hidden, false);
  t.advance(1000);
  assert.equal(t.card.hidden, false, 'the old lift timer does not hide the new card');
  assert.equal(t.ctx.upNextLoadStarts('x'), false, 'the old hand-off is dropped');
});

test('reduced motion: no entrance, no lift; the card simply appears and goes; the title just shows', () => {
  const t = tv({ reduced: true });
  t.tick(8);
  assert.equal(t.card.hidden, false);
  assert.equal(count(t.card.adds, 'in'), 0);
  t.ctx.showUpNext({ close: true });
  assert.equal(t.card.hidden, true, 'end state at once');
  assert.equal(count(t.card.adds, 'out'), 0);
  assert.equal(t.ctx.upNextLoadStarts('Show S01E02'), true);
  assert.ok(t.now.classList.contains('in'), 'title shown at once, no wait');
  const css = source.slice(source.indexOf('<style>'), source.indexOf('</style>'));
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^@]*#upnext\.in[^@]*animation: none/, 'CSS skips it too');
});

test('the motion is CSS on transform and opacity, plays once, and load uses the hand-off', () => {
  const css = source.slice(source.indexOf('<style>'), source.indexOf('</style>'));
  for (const name of ['upnextIn', 'upnextOut']) {
    const kf = css.slice(css.indexOf('@keyframes ' + name), css.indexOf('}\n', css.indexOf('@keyframes ' + name)) + 1);
    assert.ok(kf.length > 20, name);
    const props = [...kf.matchAll(/([a-z-]+):/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(props)].sort(), ['opacity', 'transform'], name + ' animates transform and opacity only');
  }
  assert.doesNotMatch(css, /upnext(In|Out)[^;]*infinite/);
  assert.match(css, /#upnext\.in \{ animation: upnextIn \.55s cubic-bezier\(\.2,\.8,\.2,1\) both; \}/);
  assert.match(css, /#upnext\.out \{ animation: upnextOut \.5s cubic-bezier\(\.2,\.8,\.2,1\) forwards; \}/);
  assert.match(source, /<div id="nowtitle" aria-hidden="true"><div><span id="nowtitle-name"><\/span><small>Now playing<\/small><\/div><\/div>/);
  const s = source.indexOf('\nfunction load('), load = source.slice(s, source.indexOf('\n}\n', s));
  assert.match(load, /if \(!upNextLoadStarts\(media\.title\)\) showUi\(\);/);
  const st = source.indexOf('\nfunction stop('), stop = source.slice(st, source.indexOf('\n}\n', st));
  assert.match(stop, /clearNowTitle\(\)/);
});
