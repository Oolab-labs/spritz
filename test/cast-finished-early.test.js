'use strict';
// Sweep 2026-12-14 (SWEEP-partial-output-2026-12-14.md), confirmed with the bundled ffmpeg: when the
// torrent HTTP source of the live Cast pipe closes or stalls mid-film, ffmpeg logs "Error during
// demuxing: Input/output error" and still exits 0 (closed: after 16 s; stalled: after rw_timeout). The
// server then ends the response cleanly, the receiver reports IDLE/FINISHED, and main treated that as
// the film ending: session torn down, resume cleared, Up Next. A FINISHED far from the end of a live
// pipe is now a lost stream and goes to the existing recovery. A real end, or a direct cast, is unchanged.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { createRequire } = require('module');
const MAIN = path.join(__dirname, '../src/main/main.js');
const source = fs.readFileSync(MAIN, 'utf8');
const a = source.indexOf("  cast.on('ended', () => {"), b = source.indexOf('\n  });\n', a) + 6;
assert.ok(a > 0 && b > a);

function harness({ pos, dur = 600, direct = false }) {
  const sent = [], recovered = [];
  let onEnded = null;
  const ctx = {
    require: createRequire(MAIN), castLog() {}, castEngine: 'chromecast', lastCastPos: pos, lastAvTime: pos,
    castMkv: { dur, direct }, setEngine: (e) => { ctx.castEngine = e; }, send: (ch, m) => sent.push(m),
    recoverCast: (why) => recovered.push(why), cast: { on: (ev, fn) => { if (ev === 'ended') onEnded = fn; }, stop() {} },
  };
  vm.createContext(ctx);
  vm.runInContext("const { finishedOnTv } = require('./dlna-end');\n" + source.slice(a, b), ctx);
  onEnded();
  return { ctx, sent, recovered };
}

test('FINISHED 40 minutes before the end of a live pipe recovers the cast instead of ending the film', () => {
  const h = harness({ pos: 1200, dur: 3600 });
  assert.equal(h.sent.length, 0, 'told the renderer the film ended');
  assert.equal(h.recovered.length, 1);
  assert.equal(h.ctx.castEngine, 'chromecast');
});

test('FINISHED at the end is still the end', () => {
  const h = harness({ pos: 3596, dur: 3600 });
  assert.equal(JSON.stringify(h.sent), JSON.stringify([{ type: 'ended' }]));
  assert.equal(h.recovered.length, 0);
});

test('a direct (seekable) cast, which no pipe can cut short, keeps the old behaviour', () => {
  const h = harness({ pos: 1200, dur: 3600, direct: true });
  assert.equal(JSON.stringify(h.sent), JSON.stringify([{ type: 'ended' }]));
});
