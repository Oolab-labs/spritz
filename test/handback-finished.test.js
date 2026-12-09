'use strict';
const withCastIcons = require('./helpers/cast-icon-stubs');
// F10a, seen on the LG 2026-12-08: a film finished on AirPlay (the TV holds the last frame, Replay here), then
// Stop AirPlay. The hand-back reloaded it paused at the very end with "Back on this Mac. Paused here at 10:34."
// and a Play button that only ran into the end again. A film that finished on the TV comes back finished:
// Replay, and no note about where it paused.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function harness(ended) {
  const calls = [];
  const cls = new Set(['hidden']);
  const el = { textContent: '', classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) }, addEventListener() {} };
  const ctx = { st: { ended, paused: false }, sourceIntent: 'film', calls, playpause: {},
    $: () => el, showIcon: (i) => calls.push('icon ' + i), showEnded: () => calls.push('ended'), toPlayerTime: (t) => String(t),
    soda: { player: { playbackActive() {} } } };
  vm.createContext(withCastIcons(ctx));
  vm.runInContext(slice('const handBackEl = ', '// ---- end hand-back').replace(/^const |\nlet /g, (m) => m.replace(/const|let/, 'var')), ctx);
  return { ctx, calls, shown: () => !cls.has('hidden') };
}

test('Stop AirPlay after the film finished on the TV comes back on Replay, with no note', () => {
  const h = harness(true);
  vm.runInContext('lastRemoteAt = 634; handBack(true)', h.ctx);
  vm.runInContext('handBackAfterLoad(); handBackTime(634)', h.ctx); // main reloads it at the end, paused
  assert.equal(h.shown(), false);
  assert.ok(h.calls.includes('ended'));
  assert.ok(!h.calls.includes('icon play'));
});

test('the TV dropping out after the end does the same', () => {
  const h = harness(true);
  vm.runInContext('lastRemoteAt = 634; handBack(false); handBackAfterLoad()', h.ctx);
  assert.equal(h.shown(), false);
  assert.ok(h.calls.includes('ended'));
});

test('a film stopped part way still comes back paused with the note', () => {
  const h = harness(false);
  vm.runInContext('lastRemoteAt = 276; handBack(true); handBackAfterLoad()', h.ctx);
  assert.equal(h.shown(), true);
  assert.ok(!h.calls.includes('ended'));
});
