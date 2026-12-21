'use strict';
// A file played to the end is removed from history (onEnded), but the next Stop, Up Next or quit ran
// flushProgress(), which wrote it straight back at pos ≈ duration. Continue Watching takes recents(12) before it
// drops near-end entries, so after a folder binge the finished episodes filled those slots and pushed the
// in-progress titles off the row.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const withTvRequest = require('./helpers/tv-request-ctx');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');

function slice(from, to) {
  const a = source.indexOf(from), b = source.indexOf(to, a);
  assert.ok(a >= 0 && b > a, from + ' found');
  return source.slice(a, b);
}

function harness(over = {}) {
  const log = [];
  const ctx = Object.assign({ currentKey: '/Show/E01.mkv', currentTitle: 'E01', engine: 'mpv', resumeReady: true,
    lastSaveT: 0, resumeFloor: 0, lastRemotePos: 0, lastRemoteDur: 0, advancing: false, castWatchdog: null,
    tvAdvance: null, settings: {},
    // the last time-pos mpv reported before end of file: it stays in st.currentTime after the end
    st: { duration: 1500, currentTime: 1499.9, ended: false, fs: false },
    soda: { power: { block() {}, unblock() {} }, history: { save: (k, pos) => log.push(['save', k, pos]), remove: (k) => log.push(['remove', k]) } },
    nextTarget: () => null, releaseTvUpNext() {}, showIcon() {}, hideSpinner() {},
    controls: { classList: { remove() {} } }, document: { body: { style: {} } } }, over);
  ctx.Date = { now: () => 1e12 };
  vm.createContext(withTvRequest(ctx));
  vm.runInContext(slice('function onEnded(', '\n// ---- Up Next') + slice('function saveProgress(', 'let resumeOwner =') +
    '\nthis.onEnded = onEnded; this.flush = flushProgress;', ctx);
  return { ctx, log };
}

test('a file that played to the end is not written back to history by the next flush', () => {
  const { ctx, log } = harness();
  ctx.onEnded(true);
  ctx.flush(); // Stop, the Up Next file switch, or quit
  assert.deepEqual(log, [['remove', '/Show/E01.mkv']]);
});

test('a finished cast is not written back at the TV\'s last position either', () => {
  const { ctx, log } = harness({ engine: 'chromecast', lastRemotePos: 1499, lastRemoteDur: 1500 });
  ctx.onEnded(true);
  ctx.flush();
  assert.deepEqual(log, [['remove', '/Show/E01.mkv']]);
});

test('Replay after the end saves the place again on Stop', () => {
  const { ctx, log } = harness();
  ctx.onEnded(true);
  ctx.st.ended = false; ctx.st.currentTime = 312.5; // Replay clears ended; watched a while, then Stop
  ctx.flush();
  assert.deepEqual(log, [['remove', '/Show/E01.mkv'], ['save', '/Show/E01.mkv', 312.5]]);
});

test('a flush mid-file still saves the exact place (PR #103)', () => {
  const { ctx, log } = harness();
  ctx.st.currentTime = 87.4;
  ctx.flush();
  assert.deepEqual(log, [['save', '/Show/E01.mkv', 87.4]]);
});
