'use strict';
// Regression from #68, found on the LG 2026-12-08: Stop Casting mid-film (Google Cast, at 2:39) gave Replay and
// no "Paused here" note. Starting a cast stops mpv, and that stop's end-file can land while the engine is still
// 'mpv' — before enterChromecast — so showEnded() marked the film ended. #68 then read the mid-film Stop as a film
// that had finished on the TV. A cast that starts is a film playing on the TV: it is not ended.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function harness() {
  const calls = [], cls = new Set(['hidden']);
  const el = { textContent: '', classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c) }, addEventListener() {} };
  const ctx = { st: { ended: true, paused: false }, sourceIntent: 'film', playpause: {}, // ended: the handoff's stop, landed early
    $: () => el, showIcon: (i) => calls.push('icon ' + i), showEnded: () => calls.push('ended'), toPlayerTime: (t) => String(t),
    soda: { player: { playbackActive() {} } } };
  vm.createContext(ctx);
  vm.runInContext(slice('const handBackEl = ', '// ---- end hand-back').replace(/^const |\nlet /g, (m) => m.replace(/const|let/, 'var')), ctx);
  return { ctx, calls, el, shown: () => !cls.has('hidden') };
}

test('a cast that starts is not ended, so a mid-film Stop comes back paused with the note', () => {
  const h = harness();
  vm.runInContext('castStarted(); lastRemoteAt = 159; handBack(true); handBackAfterLoad()', h.ctx);
  assert.equal(h.ctx.st.ended, false);
  assert.equal(h.shown(), true);
  assert.match(h.el.textContent, /Back on this Mac\. Paused here at 159\./);
  assert.ok(!h.calls.includes('ended'));
});

test('every cast that stops mpv starts through castStarted', () => {
  assert.match(slice('function enterCasting() {', '\n}'), /castStarted\(\)/);
  assert.match(slice('function enterChromecast(', '\n}'), /castStarted\(\)/);
});
