'use strict';

// main.js requires lanserver.js at load, before app.whenReady creates the window, and lanserver
// used to decide CAN_TONEMAP right there with a synchronous `ffmpeg -hide_banner -filters`
// (execFileSync, up to 8 s). Every launch waited for that ffmpeg run before the window appeared —
// noticeably on the first launch after install, when Gatekeeper checks the binary — even though
// nothing needs the answer until a cast plan asks whether tonemapping is available.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/main/lanserver.js'), 'utf8');

const FILTERS = [
  ' ... tonemap           V->V       Conversion to/from different dynamic ranges.',
  ' ... zscale            V->V       Apply resizing, colorspace and bit depth conversion.'
].join('\n') + '\n';

function load() {
  const calls = [];
  const ctx = {
    FFMPEG: '/bin/ffmpeg',
    require: () => ({ execFileSync: (...a) => { calls.push(a); return FILTERS; } })
  };
  vm.createContext(ctx);
  const start = source.indexOf('// One-time probe of what the BUNDLED ffmpeg');
  const end = source.indexOf('// Receiver capability profile — drives copy-vs-tr');
  assert.ok(start > 0 && end > start, 'probe block not found in lanserver.js');
  vm.runInContext(source.slice(start, end) + '\nthis.canTonemap = typeof canTonemap === "function" ? canTonemap : null;', ctx);
  return { calls, ctx };
}

test('loading lanserver runs no ffmpeg — launch does not wait for the filter probe', () => {
  const r = load();
  assert.equal(r.calls.length, 0, 'ffmpeg -filters ran ' + r.calls.length + ' time(s) at module load');
});

test('the first tonemap question runs the probe once, and the answer is remembered', () => {
  const r = load();
  assert.equal(typeof r.ctx.canTonemap, 'function', 'no lazy canTonemap() in lanserver.js');
  assert.equal(r.ctx.canTonemap(), true);
  assert.equal(r.ctx.canTonemap(), true);
  assert.equal(r.calls.length, 1);
});

test('no read of the tonemap gate is left that would need a load-time answer', () => {
  assert.doesNotMatch(source, /\bCAN_TONEMAP\b/);
});
