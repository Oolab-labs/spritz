'use strict';

// lanserver.js decides CAN_TONEMAP at module load, and main.js requires lanserver before
// app.whenReady creates the window — so every ffmpeg run in that probe is launch latency. It used
// to run `ffmpeg -hide_banner -filters` once per filter (tonemap, then zscale), synchronously, back
// to back, fetching the identical list twice. One run is enough to answer both questions.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/main/lanserver.js'), 'utf8');

const FILTERS = [
  ' ... tonemap           V->V       Conversion to/from different dynamic ranges.',
  ' ... zscale            V->V       Apply resizing, colorspace and bit depth conversion.',
  ' ... scale             V->V       Scale the input video size and/or convert the image format.'
].join('\n') + '\n';

function probe(execFileSync) {
  const calls = [];
  const ctx = {
    FFMPEG: '/bin/ffmpeg',
    require: (m) => { assert.equal(m, 'child_process'); return { execFileSync: (...a) => { calls.push(a); return execFileSync(...a); } }; }
  };
  vm.createContext(ctx);
  const start = source.indexOf('// One-time probe of what the BUNDLED ffmpeg');
  const end = source.indexOf('// Sniff a subtitle file');
  assert.ok(start > 0 && end > start, 'probe block not found in lanserver.js');
  vm.runInContext(source.slice(start, end).replace(/\bconst CAN_TONEMAP\b/, 'this.CAN_TONEMAP'), ctx);
  return { calls, CAN_TONEMAP: ctx.CAN_TONEMAP };
}

test('the filter probe runs ffmpeg once, not once per filter', () => {
  const r = probe(() => FILTERS);
  assert.equal(r.CAN_TONEMAP, true);
  assert.equal(r.calls.length, 1, 'ffmpeg -filters ran ' + r.calls.length + ' times at module load');
  assert.equal(JSON.stringify(r.calls[0].slice(0, 2)), JSON.stringify(['/bin/ffmpeg', ['-hide_banner', '-filters']])); // vm arrays are another realm's
});

test('either filter missing still turns tonemap off', () => {
  assert.equal(probe(() => FILTERS.replace(/zscale/, 'zzzzzz')).CAN_TONEMAP, false);
  assert.equal(probe(() => FILTERS.replace(/tonemap/, 'tonemapx')).CAN_TONEMAP, false);
});

test('an ffmpeg that fails to run means no tonemap, not a crash', () => {
  const r = probe(() => { throw new Error('spawn ENOENT'); });
  assert.equal(r.CAN_TONEMAP, false);
  assert.equal(r.calls.length, 1);
});
