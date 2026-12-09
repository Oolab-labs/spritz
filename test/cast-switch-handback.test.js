'use strict';
const withCastIcons = require('./helpers/cast-icon-stubs');
// Switching from one cast type to another, and the new one failing. Picking a DLNA TV while casting to a
// Chromecast (the cast menu stays reachable mid-cast whenever a Spritz Receiver is listed): main tears the
// Chromecast down (beginCast, which tells the window nothing), and when the DLNA resolve then fails,
// castFailedLocal(wasCasting = true) reloads the film here paused. But the error went out on the DLNA channel
// with no 'reloaded' flag, and the DLNA handler only hands back when the window is on DLNA. The window was
// still on Chromecast: "Casting to …" stayed up over a film that was paused here, with no note. The same for
// every pair (Chromecast/DLNA/AirPlay -> Chromecast/DLNA), and for a failed first LOAD after a switch, which
// did say 'reloaded' but handed back without leaving the old engine's overlay.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');

const mainSrc = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const rendererSrc = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const slice = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return src.slice(a, b); };

// ---- main: castFailedLocal says when it reloaded the film here ----
function castFailedLocal() {
  const sent = [], loads = [];
  const ctx = {
    mpvLastUrl: 'file:///film.mkv', lastAvTime: 1234, castEngine: 'pending',
    setEngine: (e) => { ctx.castEngine = e; }, loadOpts: (t, paused) => ({ t, paused }),
    mpvAddon: { command: (...a) => loads.push(a) },
    send: (ch, ev) => sent.push([ch, JSON.parse(JSON.stringify(ev))]) // out of the vm realm, so deepEqual compares values
  };
  vm.createContext(withCastIcons(ctx));
  vm.runInContext(slice(mainSrc, '  function castFailedLocal(', '  // Debounced cast-drop'), ctx);
  return { ctx, sent, loads };
}

test('main: a failed switch from another cast reloads the film here and says so', () => {
  const m = castFailedLocal();
  m.ctx.castFailedLocal(true, 'dlna-event', 'This source can’t be cast to a DLNA TV.');
  assert.equal(m.loads.length, 1);
  assert.deepEqual(m.sent, [['dlna-event', { type: 'error', message: 'This source can’t be cast to a DLNA TV.', reloaded: true }]]);
});

test('main: a failed cast straight from local playback does not claim a reload', () => {
  const m = castFailedLocal();
  m.ctx.castFailedLocal(false, 'cast-event', 'This source can’t be cast to this TV.');
  assert.equal(m.loads.length, 0);
  assert.deepEqual(m.sent, [['cast-event', { type: 'error', message: 'This source can’t be cast to this TV.' }]]);
});

// ---- renderer: the error hands back from whichever cast engine the window is on ----
function el() {
  const cls = new Set(['hidden']);
  return { textContent: '', addEventListener() {}, classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) } };
}
function rendererHarness(engine, from, to) {
  const els = {}, icons = [], exits = [];
  let handler;
  const ctx = {
    engine, st: { paused: false, ended: false, currentTime: 0 }, sourceIntent: 1, lastCastAttempt: null, castFailures: {},
    $: (s) => (els[s] ||= el()), toPlayerTime: (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'),
    showIcon: (i) => icons.push(i), playpause: { click() {} }, console: { warn() {} },
    hideSpinner() {}, toast() {}, renderCastMenu() {}, SpritzCastRoutes: { isConnectFailure: () => false },
    exitChromecast() { if (ctx.engine === 'chromecast' || ctx.engine === 'dlna') { exits.push(ctx.engine); ctx.engine = 'mpv'; } },
    exitCasting() { if (ctx.engine === 'airplay') { exits.push(ctx.engine); ctx.engine = 'mpv'; } },
    soda: { player: { playbackActive() {} }, cast: { onEvent: (fn) => { handler = fn; } }, dlna: { onEvent: (fn) => { handler = fn; } } }
  };
  vm.createContext(withCastIcons(ctx));
  vm.runInContext(slice(rendererSrc, '// ---- hand-back', '// ---- end hand-back') + slice(rendererSrc, from, to) +
    '\nthis.afterLoad = handBackAfterLoad; this.noteRemoteTime = noteRemoteTime;', ctx);
  return { ctx, icons, exits, note: els['#handback'], text: els['#handback-text'], fire: (ev) => handler(ev) };
}
const CAST = ['soda.cast.onEvent((ev) => {', 'soda.dlna.onEvent((ev) => {'];
const DLNA = ['soda.dlna.onEvent((ev) => {', "window.addEventListener('resize', repositionPicker);"];

for (const [from, chName, [a, b]] of [
  ['chromecast', 'DLNA', DLNA], ['airplay', 'DLNA', DLNA],
  ['dlna', 'Chromecast', CAST], ['airplay', 'Chromecast', CAST]
]) {
  test(`${from} -> ${chName} failing hands back from ${from}, paused, with the note`, () => {
    const h = rendererHarness(from, a, b);
    h.ctx.noteRemoteTime(1234); // the old TV's last report; main reloads at the same place (lastAvTime)
    h.fire({ type: 'error', message: 'nope', reloaded: true });
    assert.deepEqual(h.exits, [from]); // the old engine's overlay is gone
    assert.equal(h.ctx.engine, 'mpv');
    h.ctx.st.paused = false; h.ctx.afterLoad(); // main's paused reload lands; file-loaded assumed it plays
    assert.equal(h.ctx.st.paused, true);
    assert.equal(h.icons.at(-1), 'play');
    assert.equal(h.note.classList.contains('hidden'), false);
    assert.equal(h.text.textContent, 'The TV stopped. Paused here at 20:34.');
  });
}

test('an error on the other channel that did not reload the film leaves the current cast alone', () => {
  const h = rendererHarness('chromecast', ...DLNA);
  h.fire({ type: 'error', message: 'Discovery hiccup' });
  assert.deepEqual(h.exits, []);
  assert.equal(h.ctx.engine, 'chromecast');
  assert.equal(h.note.classList.contains('hidden'), true);
});
