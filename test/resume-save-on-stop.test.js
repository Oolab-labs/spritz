'use strict';
// Stop, switching files and quitting must save the exact place. Measured on rc.19 (2026-12-09 hardware pass):
// stopped at 1:27, the Continue Watching card resumed at 1:22 — the last of the saves throttled to one per 5 s.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');

function harness(over = {}) {
  const saves = [];
  const ctx = Object.assign({ currentKey: '/A.mkv', currentTitle: 'A', engine: 'mpv', resumeReady: true, lastSaveT: 0,
    resumeFloor: 0, lastRemotePos: 0, lastRemoteDur: 0, st: { duration: 180, currentTime: 0 },
    soda: { history: { save: (k, pos, dur) => saves.push([k, pos, dur]) } } }, over);
  ctx.Date = { now: () => 1e12 };
  vm.createContext(ctx);
  const start = source.indexOf('function saveProgress(');
  vm.runInContext(source.slice(start, source.indexOf('let resumeOwner =')) +
    '\nthis.save = saveProgress; this.flush = flushProgress;', ctx);
  return { ctx, saves };
}
function body(name) {
  const at = source.indexOf('function ' + name + '(');
  assert.ok(at >= 0, name + ' exists');
  return source.slice(at, source.indexOf('\n}\n', at));
}

test('a flush saves the exact place even right after a throttled save', () => {
  const { ctx, saves } = harness();
  ctx.lastSaveT = 1e12 - 1000; // saved 1 s ago: the 5 s throttle would drop this
  ctx.st.currentTime = 87.4;
  ctx.flush();
  assert.deepEqual(saves, [['/A.mkv', 87.4, 180]]);
});

test('a flush keeps the guards: no save before the offer is read, below an unanswered offer, or near 0', () => {
  for (const over of [{ resumeReady: false }, { resumeFloor: 300 }, { currentKey: null }]) {
    const { ctx, saves } = harness(over);
    ctx.st.currentTime = 87.4; ctx.flush();
    assert.deepEqual(saves, [], JSON.stringify(over));
  }
  const { ctx, saves } = harness();
  ctx.st.currentTime = 0.5; ctx.flush();
  assert.deepEqual(saves, []);
});

test('a flush during a cast saves the TV position the Mac last heard', () => {
  const { ctx, saves } = harness({ engine: 'chromecast', lastRemotePos: 61.2, lastRemoteDur: 180 });
  ctx.lastSaveT = 1e12 - 1000;
  ctx.flush();
  assert.deepEqual(saves, [['/A.mkv', 61.2, 180]]);
});

test('stop() flushes before it stops mpv and clears the clock', () => {
  const b = body('stop');
  const f = b.indexOf('flushProgress()');
  assert.ok(f >= 0, 'stop() calls flushProgress()');
  assert.ok(f < b.indexOf('soda.player.stop()'), 'before mpv stops');
  assert.ok(f < b.indexOf('st.duration = st.currentTime ='), 'before the clock is cleared');
  assert.ok(f < b.indexOf("leaveReceiver(false)"), 'before a receiver session is left');
});

test('switching files flushes the one being left', () => {
  const b = body('routeSource');
  const f = b.indexOf('flushProgress()');
  assert.ok(f >= 0, 'routeSource() calls flushProgress()');
  assert.ok(f < b.indexOf('++sourceIntent'), 'before the new source takes over');
});

test('closing the window flushes, and the main process writes after the window is gone', () => {
  assert.match(source, /addEventListener\('beforeunload', *\(\) *=> *flushProgress\(\)\)/);
  assert.match(main, /app\.on\('will-quit'[\s\S]{0,200}history\.flush\(\)/);
});

test('cast progress records the last TV position for a later flush', () => {
  const b = body('updateRemoteTime');
  assert.match(b, /lastRemotePos = cur/);
  assert.match(b, /lastRemoteDur = dur/);
});
