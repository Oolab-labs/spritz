'use strict';
// What the viewer lived through on the TV, in the log (streaming assessment 2026-12-21, fix 5). A 3 min pause could
// not be explained, buffering on the TV was received and dropped, and the wait after picking the TV was only known
// for the last run. These run the real session handling and the real playToReceiver.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const viewing = require('../src/main/receiver-viewing-log');

function tv() {
  const lines = []; let now = 0;
  const v = viewing.create({ log: (m) => lines.push(m), clock: () => now });
  const s = { receiverId: 'lg', state: 'playing', currentTime: 100, mediaId: 'm1' };
  // As the service does it: the note is taken before the session's state changes.
  const state = (st, flags, at) => { now = at; const note = v.state(s, { state: st, flags }); s.state = st; return note; };
  return { v, s, lines, state, at: (t) => { now = t; } };
}

test('buffering during the film: when it started, and how long it lasted', () => {
  const t = tv();
  t.state('playing', ['waiting'], 1000);
  t.state('playing', ['waiting'], 2000); // repeated reports are one wait
  t.state('playing', [], 5200);
  assert.deepEqual(t.lines, ['lg buffering at 100.0s', 'lg buffering ended after 4.2s']);
});

test('the noisy stalled flag, and waiting before the film has started, are not buffering', () => {
  const t = tv();
  t.state('playing', ['stalled'], 1000);
  t.s.state = 'loading';
  t.state('loading', ['waiting'], 2000);
  assert.deepEqual(t.lines, []);
});

test('buffering caused by a seek says so', () => {
  const t = tv(); t.v.position(t.s, { seeking: true });
  t.state('playing', ['waiting'], 1000);
  assert.deepEqual(t.lines, ['lg buffering at 100.0s after a seek']);
});

test('a pause or stop ends the wait it interrupts', () => {
  const t = tv();
  t.state('playing', ['waiting'], 0); t.state('paused', ['waiting'], 3000);
  assert.deepEqual(t.lines, ['lg buffering at 100.0s', 'lg buffering ended after 3.0s (paused)']);
});

test('a pause says whether this Mac asked for it; an old request does not count', () => {
  const t = tv();
  t.v.asked('lg', 'pause');
  assert.equal(t.state('paused', [], 300), ' (asked by this Mac)');
  assert.equal(t.state('playing', [], 9000), ' (not asked by this Mac)');
  t.v.asked('lg', 'pause');
  assert.equal(t.state('paused', [], 60000), ' (not asked by this Mac)', 'a minute later it was something else');
  t.s.state = 'loading';
  assert.equal(t.state('playing', [], 61000), '', 'a film starting is not a resume');
});

test('the service: a paused line names who asked, and buffering is logged', async () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/main/receiver-service.js'), 'utf8');
  const start = src.indexOf("    h.on('state', ("), end = src.indexOf("\n    });\n", start) + 8;
  const lines = [], s = { receiverId: 'lg', state: 'playing', currentTime: 1433.9, mediaId: 'm1' };
  let onState, now = 0;
  const log = (m) => lines.push(m);
  const ctx = { h: { on: (n, f) => { onState = f; } }, sessions: new Map([['sid', s]]), ownsReport: () => true, log, R: { short: (x) => x },
    has: (o, k) => Object.prototype.hasOwnProperty.call(o, k), desired: new Map(), clearPlayback() {}, ev: { emit() {} }, clock: () => now, emitTargets() {},
    viewing: viewing.create({ log, clock: () => now }) };
  vm.createContext(ctx); vm.runInContext(src.slice(start, end), ctx);
  onState({ sessionId: 'sid', msg: { mediaId: 'm1', state: 'playing', flags: ['waiting'] } });
  now = 2500; onState({ sessionId: 'sid', msg: { mediaId: 'm1', state: 'playing', flags: [] } });
  onState({ sessionId: 'sid', msg: { mediaId: 'm1', state: 'paused', flags: [] } });
  assert.deepEqual(lines, ['lg buffering at 1433.9s', 'lg buffering ended after 2.5s', 'lg paused at 1433.9s (not asked by this Mac)']);
});

test('playToReceiver logs the request and how long the TV waited for an answer', async () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  const from = src.indexOf('  function playToReceiver('), to = src.indexOf('\n  }\n', from) + 4;
  const lines = [];
  const ctx = { require: (m) => (m === 'crypto' ? require('crypto') : require(path.join(__dirname, '../src/main', m))), console: { log: (m) => lines.push(m) },
    retireReceiverIntent: () => 1, receiverIntent: 1, loadGen: 1, mpvLastUrl: 'magnet:?x', startReceivers: () => ({ profile: () => null }), mpvPos: () => 714.33, lastAvTime: 0,
    lan: {}, receiverTransportFor: () => ctx.lan, receiverPlan: null, letGoOfCast() {}, receiverTitle: () => 'F', castEngine: 'mpv', pendingReceiverOperation: null, macAudioOrdinal: () => null,
    receiverSourceWaiting: () => false, recordErr() {}, setTimeout, clearTimeout, Date, Number, Promise, String, isTorrentUrl: () => false,
    resolveCastable: (_s, cb) => { setTimeout(() => cb(null), 30); return () => {}; } };
  ctx.outgoing = require('../src/main/receiver-outgoing').createOutgoing();
  vm.createContext(ctx); vm.runInContext(src.slice(from, to), ctx);
  const r = await ctx.playToReceiver('lg', {});
  assert.equal(r.ok, false);
  assert.match(lines[0], /receiver: play requested at 714\.3s$/);
  assert.match(lines[lines.length - 1], /receiver: play failed after 0\.\ds — this source cannot be prepared/);
});
