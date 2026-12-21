'use strict';
// Seen on the LG 2026-12-08: while a film played over AirPlay, the Mac's play button showed Replay. Handing a
// film to a TV stops mpv (main.js handOffToAirplay: command('stop')); that stop arrives as an end-file that is
// not a finish, after the overlay is already up, and showEnded() put Replay on the button. The film has not
// ended — it moved to the TV — so a stop while a TV route is playing must leave the controls alone.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const withTvRequest = require('./helpers/tv-request-ctx');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function harness(engine) {
  const icons = [];
  const ctx = { engine, castWatchdog: null, advancing: false, currentKey: 'k', tvAdvance: null, releaseTvUpNext() {}, st: { ended: false, fs: false },
    showIcon: (i) => icons.push(i), hideSpinner() {}, controls: { classList: { remove() {} } }, document: { body: { style: {} } },
    soda: { power: { block() {}, unblock() {} }, history: { remove() {} }, fullscreen: { toggle() {} } }, nextTarget: () => null };
  vm.createContext(withTvRequest(ctx));
  vm.runInContext(slice('function onEnded(genuine) {', '\n// ---- Up Next'), ctx);
  return { ctx, icons };
}

for (const engine of ['airplay', 'chromecast', 'dlna', 'receiver']) {
  test(`mpv stopping for the handoff leaves ${engine} playback alone`, () => {
    const h = harness(engine);
    vm.runInContext('onEnded(false)', h.ctx);
    assert.deepEqual(h.icons, []);
    assert.equal(h.ctx.st.ended, false);
  });
}

test('a stop on the Mac still ends on Replay', () => {
  const h = harness('mpv');
  vm.runInContext('onEnded(false)', h.ctx);
  assert.deepEqual(h.icons, ['replay']);
  assert.equal(h.ctx.st.ended, true);
});
