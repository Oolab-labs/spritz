'use strict';
const withCastIcons = require('./helpers/cast-icon-stubs');
// A Chromecast or DLNA cast whose first LOAD fails. Main has already stopped mpv to hand the film over, so on the
// failure it reloads the film with pause=yes (resumeLocalFrom*). The window only handed back when it had already
// switched to the cast engine, and it switches on 'started', which a failed load never sends. So nothing put the
// paused state back: file-loaded set st.paused = false and the controls showed Pause over a paused film, with no
// "Paused here" note. Every failed cast load did this.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');

const mainSrc = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const rendererSrc = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const slice = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return src.slice(a, b); };

// ---- main: the error after a failed first LOAD says the film was reloaded here ----
function mainCtx(extra) {
  const sent = [], ctx = Object.assign({
    loadGen: 1, lastAvTime: 300, mpvLastUrl: 'file:///film.mkv', lastCastTitle: 'Film', externalSubs: [],
    castMkv: null, castEngine: 'mpv', pendingObservation: null, lastIdleReason: null, console: { error() {} },
    setEngine: (e) => { ctx.castEngine = e; }, mpvPos: () => 300, filmPos: () => 300, mpvAddon: { command() {} },
    subGuard: { begin() {}, end() {}, supersede() {} }, deviceMemory: { keyFor: () => null, noteFailure() {} },
    lan: { castMime: () => 'video/x-matroska' }, ctypeFor: () => 'video/mp4',
    send: (ch, ev) => sent.push([ch, JSON.parse(JSON.stringify(ev))]) // out of the vm realm, so deepEqual compares values
  }, extra);
  vm.createContext(withCastIcons(ctx));
  return { ctx, sent };
}

test('Chromecast: a failed first LOAD tells the window main reloaded the film here', () => {
  let resumed = 0;
  const { ctx, sent } = mainCtx({ cast: { load: (_h, _m, cb) => cb(new Error('LOAD_FAILED')), stop() {} },
    resumeLocalFromChromecast: () => { resumed++; } });
  vm.runInContext(slice(mainSrc, '  function doCastLoad(', '  // Re-cast the MKV transport at a new position'), ctx);
  ctx.doCastLoad('tv', 'http://mac/mkv/a', [], 1, { startSec: 300 });
  assert.equal(resumed, 1);
  assert.deepEqual(sent, [['cast-event', { type: 'error', message: 'LOAD_FAILED', reloaded: true }]]);
});

test('DLNA: a failed first LOAD tells the window main reloaded the film here', () => {
  let resumed = 0, handler;
  const { ctx, sent } = mainCtx({
    ipcMain: { on: (ch, fn) => { if (ch === 'dlna:load') handler = fn; } },
    castAttempt: 0, isCasting: () => false, captureTracks() {}, dlnaLocalPath: () => null, safeFileSize: () => 0, mpvDur: () => 0, beginCast() {},
    resolveDlna: (_u, cb) => cb('http://mac/dlna/film.mkv'), castFailedLocal() { throw new Error('not this path'); },
    dlnaContentType: () => 'video/x-matroska', startDlnaPoll() {},
    dlna: { load: (_l, _m, cb) => cb(new Error('UPnP 701')), stop() {} },
    resumeLocalFromDlna: () => { resumed++; } });
  vm.runInContext(slice(mainSrc, "  ipcMain.on('dlna:load'", '  // The on-disk path of a LOCAL source'), ctx);
  handler(null, { location: 'http://tv/desc.xml' });
  assert.equal(resumed, 1);
  assert.deepEqual(sent, [['dlna-event', { type: 'error', message: 'UPnP 701', reloaded: true }]]);
});

// ---- renderer: that error hands back even though the window never switched to the cast engine ----
function el() {
  const cls = new Set(['hidden']);
  return { textContent: '', addEventListener() {}, classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) } };
}
function rendererHarness(from, to) {
  const els = {}, icons = [];
  let handler;
  const ctx = {
    engine: 'mpv', st: { paused: false, ended: false, currentTime: 0 }, sourceIntent: 1, lastCastAttempt: null, castFailures: {},
    $: (s) => (els[s] ||= el()), toPlayerTime: (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'),
    showIcon: (i) => icons.push(i), playpause: { click() {} }, console: { warn() {} },
    hideSpinner() {}, toast() {}, renderCastMenu() {}, exitChromecast() {}, SpritzCastRoutes: { isConnectFailure: () => false },
    soda: { power: { block() {}, unblock() {} }, player: { playbackActive() {} }, cast: { onEvent: (fn) => { handler = fn; } }, dlna: { onEvent: (fn) => { handler = fn; } } }
  };
  vm.createContext(withCastIcons(ctx));
  // hand-back first: the cast handlers call it, as in the page (function declarations are hoisted there too)
  vm.runInContext(slice(rendererSrc, '// ---- hand-back', '// ---- end hand-back') + slice(rendererSrc, from, to) +
    '\nthis.afterLoad = handBackAfterLoad; this.noteRemoteTime = noteRemoteTime;', ctx);
  return { ctx, icons, note: els['#handback'], text: els['#handback-text'], fire: (ev) => handler(ev) };
}
const CAST = ['soda.cast.onEvent((ev) => {', 'soda.dlna.onEvent((ev) => {'];
const DLNA = ['soda.dlna.onEvent((ev) => {', "window.addEventListener('resize', repositionPicker);"];

for (const [name, [from, to]] of [['Chromecast', CAST], ['DLNA', DLNA]]) {
  test(name + ': a failed first LOAD leaves the film paused here, and says so', () => {
    const h = rendererHarness(from, to);
    h.ctx.noteRemoteTime(1234); // a previous cast's place must not be what the note says
    h.ctx.st.currentTime = 300; // where the film was on the Mac; main reloads it here (lastAvTime)
    h.ctx.st.ended = true;      // the stop that handed the film over can mark it ended (see castStarted)
    h.fire({ type: 'error', message: 'LOAD_FAILED', reloaded: true });
    h.ctx.st.paused = false; h.ctx.afterLoad(); // main's paused reload lands; file-loaded assumed it plays
    assert.equal(h.ctx.st.paused, true);
    assert.equal(h.icons.at(-1), 'play');
    assert.equal(h.note.classList.contains('hidden'), false);
    assert.equal(h.text.textContent, 'The TV stopped. Paused here at 5:00.');
  });

  test(name + ': an error that did not reload the film leaves playback alone', () => {
    // castFailedLocal from a source that cannot be cast: mpv was never stopped, the film is still playing.
    const h = rendererHarness(from, to);
    h.fire({ type: 'error', message: 'This source can’t be cast to this TV.' });
    h.ctx.afterLoad();
    assert.equal(h.ctx.st.paused, false);
    assert.equal(h.note.classList.contains('hidden'), true);
  });
}
