'use strict';

// A Chromecast seek moves the film, but the position every later re-cast starts from (lastCastPos) was
// only ever written by the TV's status reports. Until the TV reported PLAYING at the new place, about
// 2 s after the seek, a subtitle, audio, burn-in or subtitle-sync change re-cast from where the film had
// been BEFORE the seek. Hardware, rc.20, 2026-12-17: seek to 700 s, pick SDH 0.9 s later, and the LG
// restarted at 154 s ("receiver state IDLE -> BUFFERING at 154s"). The viewer sees the episode jump
// back and replay a stretch they already watched.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };
const code = slice("  cast.on('status', (s) => {", '  // Receiver finished the media') +
  slice('  function recastMkv(', '  // Re-establish a cast whose stream died') +
  slice('  let seekTimer = null, seekTarget = 0;', "  ipcMain.on('cast:stop'") +
  slice("  ipcMain.on('cast:selectTrack'", '  // ---- torrent ----');

// timers: 'sync' fires the seek debounce at once (the seek has already gone out); 'held' keeps it
// pending, so a choice made inside the 400 ms debounce can be tested.
// hold: the seek hold main.js uses; pass a stub to see what the code did without it.
function harness({ timers = 'sync', direct = false, hold } = {}) {
  const serves = [], seeks = [], pending = [];
  const handlers = {};
  const ctx = {
    castMkv: { host: 'tv', input: '/film.mkv', direct, audioTrack: 0, burnSub: null, caps: {}, subDelay: 0, menuSubs: [], subPick: -1 },
    castEngine: 'chromecast', loadGen: 1, externalSubs: [], lastCastTitle: 'Film', lastIdleReason: null,
    lastCastPos: 154, lastAvTime: 154, // where the TV last reported it was: before the seek
    subGuard: { begin() {}, end() {}, supersede() {} },
    lan: { serveMkv: (_i, opts, cb) => { serves.push({ opts, cb }); }, castMime: () => 'video/mp4', castOrigin: () => 0, noteCastPosition() {} },
    cast: { connectedHost: () => 'tv', load: (_h, _m, cb) => cb(null), setTrack() {}, seek: (t) => seeks.push(t), on: (ev, fn) => { handlers['cast.' + ev] = fn; } },
    seekHold: hold || require('../src/main/cast-seek-hold').createSeekHold(),
    // The status handler's collaborators, reduced to what positions need: every PLAYING report is believable.
    lastPlayerState: 'PLAYING', castLog() {}, castRecovery: { endedByViewer: () => false }, endCastByViewer() {},
    confirmObservation() {}, trustPosition: () => true, effectiveState: (s, last) => s || last, adoptReceiverSub() {},
    playheadUpdate: () => null, mpvLastUrl: null, torrent: { setPlayhead() {} },
    send() {}, resumeLocalFromChromecast() {},
    setTimeout: (fn) => { if (timers === 'sync') { fn(); return 1; } pending.push(fn); return pending.length; },
    clearTimeout() {},
    ipcMain: { on: (ch, fn) => { handlers[ch] = fn; } }
  };
  vm.createContext(ctx); vm.runInContext(code, ctx);
  const lastStart = () => serves[serves.length - 1].opts.startSec;
  const report = (currentTime, playerState) => handlers['cast.status']({ currentTime, playerState });
  return { ctx, serves, seeks, pending, handlers, lastStart, report };
}

test('a subtitle picked right after a seek re-casts from the seek target, not the old position', () => {
  const h = harness();
  h.handlers['cast:seek'](null, { t: 700 });
  assert.equal(h.lastStart(), 700);
  h.handlers['cast:selectTrack'](null, { kind: 'subs', id: 1001 }); // before the TV reports from 700
  assert.equal(h.lastStart(), 700, 'the subtitle re-cast must start where the viewer just seeked to');
});

test('an audio-language change right after a seek re-casts from the seek target', () => {
  const h = harness();
  h.handlers['cast:seek'](null, { t: 700 });
  h.handlers['cast:setSourceAudio'](null, { idx: 1 });
  assert.equal(h.lastStart(), 700);
});

test('a burn-in change right after a seek re-casts from the seek target', () => {
  const h = harness();
  h.handlers['cast:seek'](null, { t: 700 });
  h.handlers['cast:setBurnSub'](null, { subIdx: 2 });
  assert.equal(h.lastStart(), 700);
});

test('a subtitle-sync nudge right after a seek re-casts from the seek target', () => {
  const h = harness();
  h.handlers['cast:seek'](null, { t: 700 });
  h.handlers['cast:subDelay'](null, { delta: 0.5 });
  assert.equal(h.lastStart(), 700);
});

test('a subtitle picked inside the seek debounce re-casts from the seek target', () => {
  const h = harness({ timers: 'held' });
  h.handlers['cast:seek'](null, { t: 700 }); // the seek's own re-cast is still waiting out its 400 ms
  h.handlers['cast:selectTrack'](null, { kind: 'subs', id: 1001 });
  assert.equal(h.lastStart(), 700);
});

test('a seek back to the very start is kept: 0 is a position, not "unknown"', () => {
  const h = harness();
  h.handlers['cast:seek'](null, { t: 0 });
  h.handlers['cast:selectTrack'](null, { kind: 'subs', id: 1001 });
  assert.equal(h.lastStart(), 0);
});

test('on a seekable (direct) cast, a subtitle picked right after a seek re-casts from the seek target', () => {
  const h = harness({ direct: true });
  h.handlers['cast:seek'](null, { t: 700 });
  assert.deepEqual(h.seeks, [700], 'a direct cast still seeks natively');
  h.handlers['cast:selectTrack'](null, { kind: 'subs', id: 1001 });
  assert.equal(h.lastStart(), 700);
});

// What the first fix missed on the TV: the old session goes on playing, and reporting, until the
// re-cast's LOAD replaces it. Those reports arrived after the seek and overwrote its target.
test('the TV still reporting the old place after a seek does not undo the seek target', () => {
  const h = harness();
  h.handlers['cast:seek'](null, { t: 700 });
  h.report(162, 'PLAYING'); h.report(163);   // the old session, not yet replaced
  h.handlers['cast:selectTrack'](null, { kind: 'subs', id: 1001 });
  assert.equal(h.lastStart(), 700, 'the subtitle re-cast must start at the seek target');
});

test('without the hold, the old place overwrites the target (what rc.20 did on the LG)', () => {
  const h = harness({ hold: { set() {}, clear() {}, accept: () => true } });
  h.handlers['cast:seek'](null, { t: 700 });
  h.report(162, 'PLAYING');
  h.handlers['cast:selectTrack'](null, { kind: 'subs', id: 1001 });
  assert.equal(h.lastStart(), 162);
});

test('once the TV reports from the seek target, its reports are the position again', () => {
  const h = harness();
  h.handlers['cast:seek'](null, { t: 700 });
  h.report(162, 'PLAYING');
  h.report(701);            // the re-cast is showing: the TV got there
  h.report(742);            // and has played on
  h.handlers['cast:selectTrack'](null, { kind: 'subs', id: 1001 });
  assert.equal(h.lastStart(), 742);
});

test('with no seek, the TV\'s reports are the position as before', () => {
  const h = harness();
  h.report(300, 'PLAYING');
  h.handlers['cast:selectTrack'](null, { kind: 'subs', id: 1001 });
  assert.equal(h.lastStart(), 300);
});

test('a seek that never lands stops holding: the TV is trusted again after the hold expires', () => {
  let t = 0;
  const h = harness({ hold: require('../src/main/cast-seek-hold').createSeekHold({ ttlMs: 30000, now: () => t }) });
  h.handlers['cast:seek'](null, { t: 700 });
  t = 31000;
  h.report(170, 'PLAYING');
  h.handlers['cast:selectTrack'](null, { kind: 'subs', id: 1001 });
  assert.equal(h.lastStart(), 170);
});
