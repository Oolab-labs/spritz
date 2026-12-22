'use strict';
// Up Next (C02). The end of a file used to roll straight into the next one, with no way to stop it short of
// racing for the Stop button. A card now names what comes next and counts down 8 s; Cancel or any key keeps you
// on Replay. After 3 automatic advances with no input for 90 minutes it asks "Still watching?" and plays
// nothing until asked (on by default, decided 2026-12-06: otherwise a torrent season downloads all night).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const withTvRequest = require('./helpers/tv-request-ctx');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function el(id) {
  const cls = new Set(id === 'upnext' ? ['hidden'] : []);
  return { id, textContent: '', style: {}, focus() {}, addEventListener() {},
    classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c), toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) } };
}
function harness({ queue = ['/A.mp4', '/B.mp4'], index = 0, settings = {}, folder } = {}) {
  const loads = [], timers = [], listeners = [], els = {};
  let clock = 1e9;
  const ctx = {
    $: (sel) => (els[sel.slice(1)] ||= el(sel.slice(1))),
    document: { body: { style: {} }, addEventListener: (type, fn, capture) => listeners.push({ type, fn, capture }) },
    Date: { now: () => clock },
    setInterval: (fn) => { timers.push(fn); return timers.length; }, clearInterval: (id) => { timers[id - 1] = null; },
    settings: Object.assign({ repeat: 'off', shuffle: false, stillWatching: true }, settings),
    playQueue: queue.slice(), qIndex: index, detachedQueueSource: null, torrentQueue: [], torrentIdx: -1,
    currentLocalPath: folder ? '/Show/Show.S01E02.mkv' : null, currentKey: null, sourceIntent: 0, folderIntent: 0,
    advancing: false, castAdvanceHost: null, st: { fs: false, ended: false },
    controls: el('controls'), showIcon() {}, hideSpinner() {}, showSpinner() {},
    titleFromSrc: (s) => s.split('/').pop().replace(/\.[^.]+$/, ''),
    routeSource: (s) => loads.push(s), selectTorrentFile: (i) => loads.push('file ' + i),
    soda: { power: { block() {}, unblock() {} }, history: { remove() {} }, fullscreen: { toggle() {} }, fsSiblings: async () => folder },
  };
  vm.createContext(withTvRequest(ctx));
  vm.runInContext(slice('function onEnded(', '// ---- Next episode button') +
    slice('function removeQueueItem(', '// Prev/Next + playlist buttons') +
    '\nthis.onEnded = onEnded; this.cancel = cancelUpNext; this.accept = acceptUpNext; this.playNext = playNext;' +
    'this.setTv = (fn) => { tvAdvance = fn; }; this.tv = () => tvAdvance;' +
    '', ctx);
  const card = () => els.upnext;
  return {
    ctx, loads, card,
    shown: () => !card().classList.contains('hidden'),
    text: () => [els['upnext-k'].textContent, els['upnext-name'].textContent, els['upnext-go-label'].textContent],
    tick: (n = 1) => { for (let i = 0; i < n; i++) timers.filter(Boolean).forEach((fn) => fn()); },
    key: (key) => listeners.filter((l) => l.type === 'keydown' && l.capture).forEach((l) => l.fn({ key, target: {}, preventDefault() {}, stopImmediatePropagation() {} })),
    click: (inside) => listeners.filter((l) => l.type === 'mousedown' && l.capture).forEach((l) => l.fn({ target: { closest: (s) => (inside && s.includes(inside) ? {} : null) } })),
    advanceClock: (ms) => { clock += ms; },
  };
}

test('the end of a file shows Up Next instead of playing the next item at once', () => {
  const h = harness();
  h.ctx.onEnded(true);
  assert.deepEqual(h.loads, []);
  assert.equal(h.shown(), true);
  assert.deepEqual(h.text(), ['Up next', 'B', 'Play now · 8']);
  h.tick(3); assert.equal(h.text()[2], 'Play now · 5');
  h.tick(4); assert.deepEqual(h.loads, []);
  h.tick(); assert.deepEqual(h.loads, ['/B.mp4']); // after 8 s
  assert.equal(h.shown(), false);
});

test('Play now plays at once; Cancel stays on Replay', () => {
  const a = harness(); a.ctx.onEnded(true); a.ctx.accept(false);
  assert.deepEqual(a.loads, ['/B.mp4']);
  const c = harness(); c.ctx.onEnded(true); c.ctx.cancel(); c.tick(10);
  assert.deepEqual(c.loads, []); assert.equal(c.shown(), false); assert.equal(c.ctx.st.ended, true); assert.equal(c.ctx.advancing, false);
});

test('Return plays now; any other key cancels', () => {
  const r = harness(); r.ctx.onEnded(true); r.key('Enter');
  assert.deepEqual(r.loads, ['/B.mp4']);
  for (const k of ['Escape', ' ', 'ArrowRight', 'm']) {
    const h = harness(); h.ctx.onEnded(true); h.key(k); h.tick(10);
    assert.deepEqual(h.loads, [], k); assert.equal(h.shown(), false, k);
  }
});

test('a click on the video cancels; a click on the card or the control bar does not count down into a load', () => {
  const v = harness(); v.ctx.onEnded(true); v.click(null); v.tick(10);
  assert.deepEqual(v.loads, []); assert.equal(v.shown(), false);
  const c = harness(); c.ctx.onEnded(true); c.click('#upnext'); assert.equal(c.shown(), true);
  const b = harness(); b.ctx.onEnded(true); b.click('.controls'); b.tick(10);
  assert.deepEqual(b.loads, []); assert.equal(b.ctx.advancing, false); // Replay / Next act on their own
});

test('nothing next: Replay, no card; repeat-one loops with no card', () => {
  const n = harness({ queue: ['/A.mp4'] }); n.ctx.onEnded(true);
  assert.equal(n.shown(), false); assert.equal(n.ctx.st.ended, true); assert.deepEqual(n.loads, []);
  const r = harness({ queue: ['/A.mp4'], settings: { repeat: 'one' } }); r.ctx.onEnded(true);
  assert.equal(r.shown(), false); assert.deepEqual(r.loads, ['/A.mp4']);
});

test('the next episode in the folder is named, then played', async () => {
  const h = harness({ queue: [], index: -1, folder: { next: '/Show/Show.S01E03.mkv' } });
  h.ctx.onEnded(true); await new Promise(setImmediate);
  assert.deepEqual(h.text(), ['Up next', 'Show.S01E03', 'Play now · 8']);
  h.tick(8); assert.deepEqual(h.loads, ['/Show/Show.S01E03.mkv']);
});

test('a torrent pack names its next episode', () => {
  const h = harness({ queue: [], index: -1 });
  h.ctx.torrentQueue = [{ index: 3, name: 'Show.S01E01.mkv' }, { index: 4, name: 'Show.S01E02.mkv' }]; h.ctx.torrentIdx = 0;
  h.ctx.onEnded(true);
  assert.equal(h.text()[1], 'Show.S01E02');
  h.tick(8); assert.deepEqual(h.loads, ['file 4']);
});

test('a source that changed during the countdown is not replaced by the old Up Next', () => {
  const h = harness(); h.ctx.onEnded(true);
  h.ctx.sourceIntent++; h.tick(10);
  assert.deepEqual(h.loads, []); assert.equal(h.shown(), false);
});

function binge(h, episodes) { // automatic advances with nobody touching anything
  for (let i = 0; i < episodes; i++) { h.ctx.qIndex = 0; h.ctx.advancing = false; h.ctx.onEnded(true); h.tick(8); h.ctx.advancing = false; }
}
test('after 3 automatic episodes and 90 min without input, it asks "Still watching?" and waits', () => {
  const h = harness({ queue: ['/A.mp4', '/B.mp4'] });
  h.advanceClock(91 * 60e3); binge(h, 3); assert.equal(h.loads.length, 3);
  h.ctx.qIndex = 0; h.ctx.onEnded(true);
  assert.equal(h.text()[1], 'Still watching?'); assert.equal(h.text()[2], 'Keep watching');
  h.tick(60); assert.equal(h.loads.length, 3); // nothing plays on its own
  h.key('m'); assert.equal(h.shown(), true); // a stray key does not dismiss the question
  h.key('Enter'); assert.equal(h.loads.length, 4);
});

test('input resets the run, and the setting turns the question off', () => {
  const touched = harness(); touched.advanceClock(91 * 60e3); binge(touched, 3);
  touched.click(null); // any click (no card open) is input
  touched.ctx.qIndex = 0; touched.ctx.onEnded(true); assert.equal(touched.text()[1], 'B');
  const recent = harness(); binge(recent, 5); recent.ctx.qIndex = 0; recent.ctx.onEnded(true);
  assert.equal(recent.text()[1], 'B'); // under 90 min idle
  const off = harness({ settings: { stillWatching: false } }); off.advanceClock(91 * 60e3); binge(off, 3);
  off.ctx.qIndex = 0; off.ctx.onEnded(true); assert.equal(off.text()[1], 'B');
});

test('a TV route: the TV\'s part runs just before the next item plays, and not at all if it is cancelled', () => {
  const steps = [];
  const a = harness(); a.ctx.setTv(() => steps.push('tv')); a.ctx.onEnded(true);
  assert.deepEqual(steps, []); a.tick(8);
  assert.deepEqual(steps, ['tv']); assert.deepEqual(a.loads, ['/B.mp4']); assert.equal(a.ctx.tv(), null);
  const c = harness(); c.ctx.setTv(() => steps.push('cancelled tv')); c.ctx.onEnded(true); c.ctx.cancel(); c.tick(10);
  assert.equal(steps.includes('cancelled tv'), false); assert.equal(c.ctx.tv(), null);
  const n = harness({ queue: ['/A.mp4'] }); n.ctx.setTv(() => steps.push('none')); n.ctx.onEnded(true);
  assert.equal(steps.includes('none'), false); assert.equal(n.ctx.tv(), null); // nothing next: Replay, the TV is let go
  const r = harness({ queue: ['/A.mp4'], settings: { repeat: 'one' } }); r.ctx.setTv(() => steps.push('loop')); r.ctx.onEnded(true);
  assert.equal(steps.at(-1), 'loop'); assert.deepEqual(r.loads, ['/A.mp4']); // repeat-one goes at once, on the TV
});

// rc.19 audit #10: the Settings text promised "Still watching?" on every route, while the Spritz TV app and
// Google Cast skipped it; #86 said so. F3 part A gives every route the card, so the caveat goes. Only keys
// pressed on the Mac count as activity (F3 part B), and the text still says so.
test('the Still watching setting says only Mac keys count, and no longer excludes any route', () => {
  const html = fs.readFileSync(path.join(__dirname, '../src/renderer/index.html'), 'utf8');
  const row = html.slice(html.indexOf('Ask “Still watching?”'), html.indexOf('id="set-stillwatching"'));
  assert.match(row, /on this Mac/, 'only Mac key presses count');
  assert.doesNotMatch(row, /Not yet on/);
});
