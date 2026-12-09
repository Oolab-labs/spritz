'use strict';
// Measured on the LG 2026-12-08: Show.S01E02.mp4 opens on an I-frame that is not an IDR frame (first IDR at
// 1.37 s). The TV starts an HLS film at the live edge under its cover and corrects to the requested start; the
// correction to 0 "settled", the cover lifted, and the player froze for good: "playing", 37 s buffered, the clock
// at 0:00. Seeking did not free it (0.1, 1.4 and 2.27 all stayed stuck); a fresh load at 1.4 or 2.27 played.
// Such a film never played from the beginning, the next episode included. The TV now notices a clock that does
// not move with plenty buffered, and reloads a little later in the film, under the cover, at most twice.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

function body(name) {
  const start = source.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name + ' exists');
  let depth = 0, i = source.indexOf('{', start);
  for (; i < source.length; i++) { if (source[i] === '{') depth++; else if (source[i] === '}' && --depth === 0) break; }
  return source.slice(start, i + 1);
}

function tv({ now = 10000, time = 0, buffered = 37, paused = false, retries = 0, since = 6000, at = 0, last } = {}) {
  const loads = [];
  const msg = { mediaId: 'e02', url: 'http://mac/hls/x/index.m3u8?spritzStart=0', title: 'Show.S01E02.mp4', startSec: 0, autoplay: true };
  const ctx = { Date: { now: () => now }, media: { id: 'e02', autoplay: true, loadMsg: msg, startRetries: retries },
    video: { currentTime: time, paused, seeking: false }, filmTime: (t) => t, bufferedUntil: () => buffered,
    startWatch: { since, at, last }, startDiagnostic() {}, load: (m) => loads.push(m) };
  vm.createContext(ctx);
  const consts = source.match(/\nvar START_STALL_MS\b[^\n]*/);
  vm.runInContext((consts ? consts[0] : '') + '\n' + body('checkStartStall'), ctx);
  return { ctx, loads, msg };
}

test('a clock stuck at the start with plenty buffered reloads 2 s later, then 5 s later, then gives up', () => {
  const first = tv();
  first.ctx.checkStartStall();
  assert.equal(first.loads.length, 1);
  assert.equal(first.loads[0].startSec, 2);
  assert.equal(first.loads[0].mediaId, 'e02', 'the same film, the same report id');
  assert.equal(first.msg.startSec, 0, 'the original load message is not changed');
  const second = tv({ retries: 1 });
  second.ctx.checkStartStall();
  assert.equal(second.loads[0].startSec, 5);
  const third = tv({ retries: 2 });
  third.ctx.checkStartStall();
  assert.equal(third.loads.length, 0, 'never a loop');
});

test('no reload when the film is fine, still loading, paused, or not stuck for long enough', () => {
  for (const o of [{ time: 2.5 }, { buffered: 3 }, { paused: true }, { since: 8500 }]) {
    const t = tv(o);
    t.ctx.checkStartStall();
    assert.equal(t.loads.length, 0, JSON.stringify(o));
  }
});

test('the watch starts when the start settles, and the one-second clock runs it', () => {
  const check = body('checkPendingStart');
  const settled = check.slice(check.indexOf("plan.action === 'settled'"));
  assert.match(settled.slice(0, settled.indexOf('return;')), /startWatch = /);
  const timer = source.slice(source.indexOf('posTimer = setInterval('), source.indexOf('}, 1000);', source.indexOf('posTimer = setInterval(')));
  assert.match(timer, /checkStartStall\(\)/);
  assert.match(body('load'), /media\.loadMsg = m/);
});

// rc.19 hardware pass (2026-12-09): an mp4 resumed at 14 s (keyframes at 11.35 and 16.35) settled at 14.75, then
// the LG snapped back to the keyframe and played on from 11.5. The clock moved every second, but it was not 0.5 s
// past 14.75 within 3 s, so the TV reloaded at +2 s and again at +5 s: about 7 s skipped, two covered restarts.
test('a clock that moves behind the start target is playing, not stuck', () => {
  const t = tv({ at: 14.75, time: 14.5, last: 13.5 });
  t.ctx.checkStartStall();
  assert.equal(t.loads.length, 0, 'reloaded a film that was playing');
  assert.equal(t.ctx.startWatch.since, 10000, 'movement restarts the stuck window');
  assert.equal(t.ctx.startWatch.last, 14.5);
});

test('a clock frozen behind the start target is still stuck', () => {
  const t = tv({ at: 14.75, time: 11.5, last: 11.5 });
  t.ctx.checkStartStall();
  assert.equal(t.loads.length, 1);
  assert.equal(t.loads[0].startSec, 2);
});
