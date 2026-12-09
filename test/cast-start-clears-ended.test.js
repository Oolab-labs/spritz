'use strict';
const withCastIcons = require('./helpers/cast-icon-stubs');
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
    soda: { power: { block() {}, unblock() {} }, player: { playbackActive() {} } } };
  vm.createContext(withCastIcons(ctx));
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

// rc.19 audit #13: the Spritz TV app route had the same gap. A film that had ended on the Mac (Replay), then
// played on the TV and stopped there mid-film, came back through restoreReceiverPosition -> handBack(byUser,
// false) with st.ended still true: Replay and no "Paused here" note, as if it had finished on the TV.
test('the Spritz TV app route starts through castStarted too', () => {
  assert.match(slice('function enterReceiver(', '\n}'), /castStarted\(\)/);
});

test('a mid-film stop on the TV app after an earlier end on the Mac comes back paused with the note', () => {
  const h = harness();                    // st.ended: true, as after a film that finished on the Mac
  vm.runInContext('castStarted(); lastRemoteAt = 74; handBack(true, false)', h.ctx);
  assert.equal(h.ctx.st.ended, false);
  assert.ok(!h.calls.includes('ended'), 'came back as finished');
  assert.match(h.el.textContent, /Paused here at 74\./);
});
