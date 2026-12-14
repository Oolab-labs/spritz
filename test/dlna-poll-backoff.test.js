'use strict';
// The DLNA status poll (main.js startDlnaPoll) fired GetPositionInfo + GetTransportInfo every second with
// no in-flight guard. Each SOAP call has a 2.5 s budget, so a slow LG ended up with ~5 requests open at
// once — hammering the very UPnP stack that was already struggling. And when the TV was switched off or
// left Wi-Fi, both callbacks got null and returned quietly: castEngine stayed 'dlna' for the rest of the
// session, the Mac showed 'casting' with a frozen scrubber, and the requests never stopped.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function harness() {
  const pos = [], ts = [], sent = [], loads = [];
  let tick = null, stops = 0;
  const ctx = {
    castEngine: 'dlna', castAttempt: 0, lastAvTime: 100, mpvLastUrl: '/film.mkv', torrent: { setPlayhead() {} },
    playheadUpdate: () => null, finishedOnTv: () => false, loadOpts: () => ({}), dlnaStartGate: () => () => true, dlnaFrozenWatch: () => () => false, dlnaLocalPath: () => '/film.mkv', dlnaPausedByUs: false,
    setInterval: (fn) => { tick = fn; return 1; }, clearInterval: () => { tick = null; },
    send: (ch, m) => sent.push(m), setEngine: (e) => { ctx.castEngine = e; },
    mpvAddon: { command: (...a) => loads.push(a) },
    dlna: { position: (cb) => pos.push(cb), transportState: (cb) => ts.push(cb), stop: () => { stops++; } }
  };
  vm.createContext(ctx);
  vm.runInContext('let dlnaPoll = null;\n' + slice('  function stopDlnaPoll()', '  // ---- Spritz Receiver') + '\nthis.startDlnaPoll = startDlnaPoll; this.polling = () => !!dlnaPoll;', ctx);
  ctx.startDlnaPoll();
  return { ctx, pos, ts, sent, loads, tick: () => tick && tick(), stops: () => stops };
}

test('a slow TV is not sent a new status request while the last one is still open', () => {
  const h = harness();
  h.tick(); h.tick(); h.tick();
  assert.equal(h.pos.length, 1, 'GetPositionInfo stacked up');
  assert.equal(h.ts.length, 1, 'GetTransportInfo stacked up');
  h.pos[0]({ cur: 5, dur: 100 });
  h.tick();
  assert.equal(h.ts.length, 1, 'polled again before GetTransportInfo answered');
  h.ts[0]('PLAYING');
  h.tick();
  assert.equal(h.pos.length, 2);
  assert.equal(h.ts.length, 2);
});

test('a TV that stops answering hands playback back to the Mac and says so', () => {
  const h = harness();
  for (let i = 0; i < 30 && h.ctx.polling(); i++) {
    h.tick();
    const n = h.ts.length - 1;
    h.pos[n](null); h.ts[n](null);
  }
  assert.equal(h.ctx.polling(), false, 'poll ran forever against a dead TV');
  assert.equal(h.ctx.castEngine, 'mpv');
  assert.ok(h.loads.some((a) => a[0] === 'loadfile' && a[1] === '/film.mkv'), 'local playback not resumed');
  assert.ok(h.sent.some((m) => m.type === 'error' && /lost contact/i.test(m.message)), 'no error shown');
});

test('one answer in between resets the count, so a flaky TV is not dropped', () => {
  const h = harness();
  for (let i = 0; i < 40; i++) {
    h.tick();
    const n = h.ts.length - 1;
    h.pos[n](null); h.ts[n](i % 5 === 4 ? 'PLAYING' : null);
  }
  assert.equal(h.ctx.polling(), true);
  assert.equal(h.ctx.castEngine, 'dlna');
});
