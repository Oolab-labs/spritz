'use strict';
const withCastIcons = require('./helpers/cast-icon-stubs');
// C23, decided 2026-12-06: when a film comes back from a TV, the Mac takes it at the TV's position, PAUSED, and
// says why. It used to reload with pause=no, so a cast that ended while nobody was at the Mac (the TV turned
// off, the Cast app closed, Wi-Fi dropped) carried on playing to an empty room. Spritz Receiver already paused
// but said nothing.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const { loadOpts } = require('../src/main/load-opts');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

test('a return from a TV reloads paused, with the tracks that were in use', () => {
  assert.equal(loadOpts({ start: 252.4, restore: true, savedAid: '2', savedSid: '3' }), 'vid=1,aid=2,sid=3,pause=yes,start=+252.4');
  assert.equal(loadOpts({}), 'vid=1,aid=1,sid=no,pause=no'); // a fresh open still plays
  assert.equal(loadOpts({ restore: true }), 'vid=1,aid=1,sid=no,pause=yes');
});

const toPlayerTime = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
function el() {
  const cls = new Set(['hidden']);
  return { textContent: '', addEventListener() {}, classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) } };
}
function noteHarness() {
  const els = {}, icons = [], active = [];
  const ctx = { $: (s) => (els[s] ||= el()), st: { paused: false }, sourceIntent: 1, toPlayerTime,
    showIcon: (i) => icons.push(i), playpause: { click() {} }, soda: { power: { block() {}, unblock() {} }, player: { playbackActive: (v) => active.push(v) } } };
  vm.createContext(withCastIcons(ctx));
  vm.runInContext(slice('// ---- hand-back', '// ---- end hand-back') +
    '\nthis.noteRemoteTime = noteRemoteTime; this.castStarted = castStarted; noteRemoteTime(252.4); this.handBack = handBack; this.afterLoad = handBackAfterLoad; this.played = handBackPlayed; this.time = handBackTime; this.clear = clearHandBack;', ctx);
  return { ctx, icons, active, note: els['#handback'], text: els['#handback-text'] };
}

test('the TV stopping leaves the film paused here, and says so', () => {
  const h = noteHarness();
  h.ctx.handBack(false);
  assert.equal(h.note.classList.contains('hidden'), false);
  assert.equal(h.text.textContent, 'The TV stopped. Paused here at 4:12.');
  assert.equal(h.ctx.st.paused, true); assert.equal(h.icons.at(-1), 'play'); assert.equal(h.active.at(-1), false);
});

test("the TV's last report of 0:00 as it stops does not move the place in the note", () => {
  // Measured on the LG over DLNA 2026-12-07: the reload landed at 0:28 and the note said 0:00. Main keeps the
  // last non-zero position (p.cur || lastAvTime); the note has to agree with it.
  const h = noteHarness(); h.ctx.castStarted(); h.ctx.noteRemoteTime(28.2); h.ctx.noteRemoteTime(0);
  h.ctx.handBack(false);
  assert.equal(h.text.textContent, 'The TV stopped. Paused here at 0:28.');
  const fresh = noteHarness(); fresh.ctx.castStarted(); fresh.ctx.handBack(false); // a new cast does not inherit the old film's place
  assert.equal(fresh.text.textContent, 'The TV stopped. Paused here at 0:00.');
});

test('after the reload the note shows where the Mac really is', () => {
  // Measured on the LG over AirPlay 2026-12-07: AVPlayer kept ticking off-route before the drop was noticed, so
  // the note said 3:04 while the reload (main ignores off-route ticks) landed at 3:00.
  const h = noteHarness(); h.ctx.castStarted(); h.ctx.noteRemoteTime(184); h.ctx.handBack(false);
  h.ctx.time(170); // a time-pos from before the reload landed does not count
  assert.equal(h.text.textContent, 'The TV stopped. Paused here at 3:04.');
  h.ctx.afterLoad(); h.ctx.time(0); h.ctx.time(180.2); h.ctx.time(181);
  assert.equal(h.text.textContent, 'The TV stopped. Paused here at 3:00.');
});

test('Stop on the Mac says it came back, not that the TV stopped', () => {
  const h = noteHarness(); h.ctx.handBack(true);
  assert.equal(h.text.textContent, 'Back on this Mac. Paused here at 4:12.');
});

test('the reload that follows keeps it paused; playing or opening something else clears the note', () => {
  const h = noteHarness(); h.ctx.handBack(false);
  h.ctx.st.paused = false; h.ctx.afterLoad(); // file-loaded assumes playing; the note puts it right
  assert.equal(h.ctx.st.paused, true); assert.equal(h.icons.at(-1), 'play'); assert.equal(h.note.classList.contains('hidden'), false);
  h.ctx.played(); assert.equal(h.note.classList.contains('hidden'), true);
  const other = noteHarness(); other.ctx.handBack(false); other.ctx.sourceIntent++; other.ctx.st.paused = false; other.ctx.afterLoad();
  assert.equal(other.ctx.st.paused, false); assert.equal(other.note.classList.contains('hidden'), true);
});

test('a pause event from before the reload does not clear the note', () => {
  const h = noteHarness(); h.ctx.handBack(false);
  h.ctx.played(); // stale "playing" from the old load, before file-loaded
  assert.equal(h.note.classList.contains('hidden'), false);
});

// Each way a cast can end hands back; a cast that finished the film does not.
function castHandlers(from, to) {
  const calls = [];
  let handler;
  const ctx = { engine: '', castHost: null, castAdvanceHost: null, currentKey: null, console: { warn() {} },
    handBack: (byUser) => calls.push(['handBack', byUser]), exitChromecast: () => calls.push('exit'), paintEndClock() {}, exitCasting: () => calls.push('exit'),
    enterCasting() {}, hideSpinner() {}, toast() {}, playNext: () => false, stop: () => calls.push('stop'), onEnded: () => calls.push('up next'), tvAdvance: null,
    SpritzCastRoutes: { isConnectFailure: () => false }, soda: { power: { block() {}, unblock() {} }, history: { remove() {} },
      cast: { onEvent: (fn) => { handler = fn; } }, dlna: { onEvent: (fn) => { handler = fn; } }, airplay: { onEvent: (fn) => { handler = fn; } } } };
  vm.createContext(withCastIcons(ctx));
  vm.runInContext(slice(from, to), ctx);
  return { ctx, calls, fire: (ev, engine) => { ctx.engine = engine; calls.length = 0; handler(ev); return calls.slice(); } };
}

test('Chromecast: stopped and lost connections hand back; the end of the film does not', () => {
  const c = castHandlers('soda.cast.onEvent((ev) => {', 'soda.dlna.onEvent((ev) => {');
  assert.deepEqual(c.fire({ type: 'stopped' }, 'chromecast'), [['handBack', false], 'exit']);
  assert.deepEqual(c.fire({ type: 'error', message: 'The TV closed the cast.' }, 'chromecast'), [['handBack', false], 'exit']);
  assert.deepEqual(c.fire({ type: 'ended' }, 'chromecast'), ['exit', 'up next']); // F3 part A: the Up Next card, not home
  assert.deepEqual(c.fire({ type: 'stopped' }, 'mpv'), ['exit']); // already back (Stop on the Mac handed back itself)
});

test('DLNA: stopped and errors hand back', () => {
  const d = castHandlers('soda.dlna.onEvent((ev) => {', "window.addEventListener('resize', repositionPicker);");
  assert.deepEqual(d.fire({ type: 'stopped' }, 'dlna'), [['handBack', false], 'exit']);
  assert.deepEqual(d.fire({ type: 'error', message: 'x' }, 'dlna'), [['handBack', false], 'exit']);
});

test('AirPlay: a dropped route and an error hand back', () => {
  const a = castHandlers('soda.airplay.onEvent((ev) => {', 'castStop.addEventListener');
  assert.deepEqual(a.fire({ type: 'external', active: false }, 'airplay'), [['handBack', false], 'exit']);
  assert.deepEqual(a.fire({ type: 'error', message: 'x' }, 'airplay'), [['handBack', false], 'exit']);
  assert.deepEqual(a.fire({ type: 'external', active: false }, 'mpv'), ['exit']);
});
