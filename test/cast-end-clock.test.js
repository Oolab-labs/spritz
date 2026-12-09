'use strict';
// A cast that finished must end on Replay with the clock at the end, as a film that ends on the Mac does.
// rc.19 hardware pass: Google Cast ended on 0:00 / 0:45 (an idle Cast receiver's last status reports 0),
// while the Spritz TV app ended on 0:46 / 0:46.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');

function fn(name) {
  const at = source.indexOf('function ' + name + '(');
  assert.ok(at >= 0, name + ' exists');
  return source.slice(at, source.indexOf('\n}\n', at) + 2);
}

test('paintEndClock puts the clock and the bar at the end of the film', () => {
  const painted = [];
  const ctx = { lastRemoteDur: 45.04, seek: { max: 100, value: 0 }, curEl: { textContent: '0:00' }, totEl: { textContent: '0:45' },
    paint: (el, pct) => painted.push(pct), toPlayerTime: (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0') };
  vm.createContext(ctx);
  vm.runInContext(fn('paintEndClock') + '\nthis.go = paintEndClock;', ctx);
  ctx.go();
  assert.equal(ctx.curEl.textContent, '0:45');
  assert.equal(ctx.totEl.textContent, '0:45');
  assert.equal(ctx.seek.value, 45.04);
  assert.deepEqual(painted, [100]);
});

test('with no duration known it leaves the clock alone', () => {
  const ctx = { lastRemoteDur: 0, seek: { max: 0, value: 0 }, curEl: { textContent: '0:00' }, totEl: { textContent: '0:00' }, paint() { throw new Error('painted'); }, toPlayerTime: String };
  vm.createContext(ctx);
  vm.runInContext(fn('paintEndClock') + '\nthis.go = paintEndClock;', ctx);
  ctx.go();
  assert.equal(ctx.curEl.textContent, '0:00');
});

test('Google Cast and DLNA endings paint the end clock before Up Next', () => {
  for (const marker of ["case 'ended': // the TV finished the film. Main already tore", "case 'ended': // the TV finished the film (main tells"]) {
    const at = source.indexOf(marker);
    assert.ok(at >= 0, marker);
    const branch = source.slice(at, source.indexOf('onEnded(true)', at) + 'onEnded(true)'.length);
    const p = branch.indexOf('paintEndClock()');
    assert.ok(p >= 0, 'paints the end clock: ' + marker);
    assert.ok(p > branch.indexOf('exitChromecast()') && p < branch.indexOf('onEnded(true)'), 'after leaving the cast, before Up Next');
  }
});
