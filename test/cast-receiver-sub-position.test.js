'use strict';
// Cast audit 2026-12-14 (cast-t5-multi-subs runs 21/22): a Google Cast resumed at 1:00 restarted from
// 0:00. The TV carries the subtitle left on in the previous cast into the next one, so its first PLAYING
// status already names a text track; Spritz reads that as a choice made on the remote and re-casts with
// the subtitle. The status handler did that BEFORE taking this status's position, so the re-cast used
// the position from before the cast began — reset to 0 at cast start.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { createRequire } = require('module');
const MAIN = path.join(__dirname, '../src/main/main.js');
const source = fs.readFileSync(MAIN, 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function harness({ origin = 60 } = {}) {
  const recasts = [];
  let onStatus = null;
  const ctx = {
    require: createRequire(MAIN), console: { log() {} },
    castMkv: { direct: false, dur: 600, menuSubs: [{ name: 'e0' }, { name: 'x0' }], subPick: -1 },
    castEngine: 'chromecast', lastPlayerState: null, lastIdleReason: null, lastAvTime: 0, seekHold: require('../src/main/cast-seek-hold').createSeekHold(), lastCastPos: 0, pendingObservation: null,
    mpvLastUrl: '/film.mkv', castLog() {}, send() {}, recordErr() {}, deviceMemory: {},
    castRecovery: { endedByViewer: () => false }, endCastByViewer() {},
    lan: { castOrigin: () => origin, noteCastPosition() {} }, torrent: { setPlayhead() {} },
    recastMkv: (at, a, s, cb) => recasts.push(at),
    cast: { on: (ev, fn) => { if (ev === 'status') onStatus = fn; }, setTrack() {} },
  };
  vm.createContext(ctx);
  vm.runInContext(
    "const { trustPosition, effectiveState } = require('./resume-point');\n" +
    "const { playheadUpdate } = require('./receiver-playhead');\n" +
    'function confirmObservation() {}\n' +
    slice('  // Guard against reacting to our own re-cast', "  // Receiver finished the media (IDLE/FINISHED)"), ctx);
  return { ctx, recasts, status: (s) => onStatus(s) };
}

test('a subtitle the TV already has on at the first PLAYING re-casts where the TV is, not at 0', () => {
  const h = harness();
  h.status({ playerState: 'IDLE', currentTime: 0, activeTrackIds: [] });
  h.status({ playerState: 'BUFFERING', currentTime: 0, activeTrackIds: [] });
  h.status({ playerState: 'PLAYING', currentTime: 0.1, activeTrackIds: [1000] }); // stream clock; film time 60.1
  assert.equal(h.recasts.length, 1, 'the carried-over subtitle is still adopted');
  assert.ok(h.recasts[0] >= 59, 're-cast from ' + h.recasts[0] + 's, the TV was at 60s');
});

test('a subtitle chosen on the remote later in the cast still re-casts at the current position', () => {
  const h = harness();
  h.status({ playerState: 'PLAYING', currentTime: 0, activeTrackIds: [] });
  for (let t = 1; t <= 30; t++) h.status({ playerState: 'PLAYING', currentTime: t, activeTrackIds: [] });
  h.status({ playerState: 'PLAYING', currentTime: 31, activeTrackIds: [1001] });
  assert.deepEqual(h.recasts.map(Math.round), [91]);
});
