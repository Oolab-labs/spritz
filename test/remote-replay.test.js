'use strict';
// Seen on the LG 2026-12-08: after a file finished on AirPlay, Replay took two presses. The first only paused (the
// TV-engine branch of the play button toggled play/pause and never looked at the Replay icon); the second restarted
// the film. One press must start it again from the beginning, on the TV, as it does on the Mac.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function icon(hidden) { const cls = new Set(hidden ? ['hidden'] : []); return { classList: { contains: (c) => cls.has(c), add: (c) => cls.add(c), remove: (c) => cls.delete(c) } }; }
function harness(engine, shown) {
  const calls = [];
  let click;
  const remote = (name) => ({ play: () => calls.push(name + ' play'), pause: () => calls.push(name + ' pause'), seek: (t) => calls.push(name + ' seek ' + t) });
  const ctx = { engine, st: { ended: shown === 'replay', loaded: true, paused: false },
    icPlay: icon(shown !== 'play'), icReplay: icon(shown !== 'replay'),
    showIcon: (i) => calls.push('icon ' + i), receiverControl() {},
    remoteSeek: (t) => calls.push('remote seek ' + t),
    playpause: { addEventListener: (_t, fn) => { click = fn; } },
    soda: { power: { block() {}, unblock() {} }, airplay: remote('airplay'), cast: remote('cast'), dlna: remote('dlna'), player: remote('mpv') } };
  vm.createContext(ctx);
  vm.runInContext('let mpvLive = true;' + slice('let reopen = null;', 'function open(src, opts)') + slice("playpause.addEventListener('click', () => {", 'stopBtn.addEventListener'), ctx);
  return { ctx, calls, press: () => { calls.length = 0; click(); return calls.slice(); } };
}

test('Replay on AirPlay starts the film again on the TV in one press', () => {
  const h = harness('airplay', 'replay');
  assert.deepEqual(h.press(), ['icon pause', 'remote seek 0', 'airplay play']);
  assert.equal(h.ctx.st.ended, false);
});

test('play and pause on the TV are unchanged', () => {
  assert.deepEqual(harness('airplay', 'play').press(), ['airplay play', 'icon pause']);
  assert.deepEqual(harness('airplay', 'pause').press(), ['airplay pause', 'icon play']);
  assert.deepEqual(harness('dlna', 'pause').press(), ['dlna pause', 'icon play']);
});

test('Replay on the Mac is unchanged', () => {
  assert.deepEqual(harness('mpv', 'replay').press(), ['icon pause', 'mpv seek 0', 'mpv play']);
});
