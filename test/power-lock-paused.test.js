'use strict';
// The display-sleep lock (powerSaveBlocker 'prevent-display-sleep', taken by soda.power.block in open()) was held
// for as long as a paused film stayed open: nothing on mpv's pause let it go, only stop() and showEnded() did. A
// MacBook left on a paused film never slept its display (and, since that assertion also blocks idle sleep, never
// slept at all). Pausing here must let go of it and playing again must take it back. A pause that mpv reports
// while the film is on a TV, or after Stop, must not touch it: the cast holds the lock, and home has none.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function pauseCase(state) {
  const log = [];
  const ctx = {
    engine: 'mpv', ...state.ctx,
    st: { ended: false, paused: false, loaded: true, ...state.st },
    showIcon() {}, handBackPlayed() {}, updateNowPlaying() {},
    controls: { classList: { remove() {} } }, document: { body: { style: {} } },
    soda: { power: { block: () => log.push('block'), unblock: () => log.push('unblock') }, player: { playbackActive() {} } }
  };
  vm.createContext(ctx);
  vm.runInContext('function onProp(name, value) { switch (name) {' + slice("    case 'pause':", "    case 'seekable':") + '} }', ctx);
  return { log, prop: (v) => vm.runInContext(`onProp('pause', ${v})`, ctx) };
}

test('pausing a film here lets the display sleep', () => {
  const p = pauseCase({ st: { paused: false } });
  p.prop(true);
  assert.deepEqual(p.log, ['unblock']);
});

test('playing it again takes the display-sleep lock back', () => {
  const p = pauseCase({ st: { paused: true } });
  p.prop(false);
  assert.deepEqual(p.log, ['block']);
});

for (const engine of ['airplay', 'chromecast', 'dlna']) {
  test(`a pause from the local player while casting (${engine}) leaves the lock alone`, () => {
    const p = pauseCase({ ctx: { engine } });
    p.prop(true);
    p.prop(false);
    assert.deepEqual(p.log, []);
  });
}

test('a pause after Stop (nothing loaded) leaves the lock alone', () => {
  const p = pauseCase({ st: { loaded: false, paused: true } });
  p.prop(false);
  p.prop(true);
  assert.deepEqual(p.log, []);
});

test('a pause on the end screen leaves the lock alone', () => {
  const p = pauseCase({ st: { ended: true } });
  p.prop(true);
  p.prop(false);
  assert.deepEqual(p.log, []);
});
