'use strict';
// A Chromecast/DLNA cast suspends the AirPlay HLS preparation (suspendAirplayPrep: SIGSTOP). When that
// preparation had not announced its first segment yet — the common case for a torrent cast soon after
// load — its startup watchdog in serveHls's launch() kept ticking on main. 25 s later it saw "no
// segment progress", SIGKILLed the stopped hw ffmpeg and launched the software fallback, which nothing
// ever suspended: a full libx264 transcode reading the same torrent for the whole cast, which is the
// exact cost suspension exists to prevent. The same unsuspended spawn happened when the cast started
// while the preparation was still probing (no hlsProc yet to stop, launch() spawns later).
//
// The real launch(), suspendAirplayPrep, resumeAirplayPrep and cancelHls run here with spawn, the
// clock and the watchdog interval stubbed.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { EventEmitter } = require('events');
const source = fs.readFileSync(path.join(__dirname, '../src/main/lanserver.js'), 'utf8');

function between(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a, 'source markers moved: ' + start);
  return source.slice(a, b);
}

function sandbox() {
  const spawned = [], signals = [], ticks = [];
  let pid = 100, now = 1000000;
  const ctx = {
    spawned, signals, ticks,
    clock: { advance: (ms) => { now += ms; } },
    Date: { now: () => now },
    spawn: (bin, args) => {
      const p = new EventEmitter(); p.pid = ++pid; p.stderr = new EventEmitter(); p.args = args;
      p.kill = (sig) => signals.push([p.pid, sig || 'SIGTERM']);
      spawned.push(p); return p;
    },
    process: { kill: (p, sig) => signals.push([p, sig]) },
    setInterval: (f) => { ticks.push(f); return f; },
    clearInterval: (f) => { const i = ticks.indexOf(f); if (i >= 0) ticks.splice(i, 1); },
    require: (m) => require(m.startsWith('./') ? path.join(__dirname, '../src/main', m) : m),
    fs: { mkdirSync() {} }, clog() {}, whoCalled: () => 'test', onAirplayHlsGone() {},
    discardDir() {}, cb() {},
  };
  vm.createContext(ctx);
  vm.runInContext(
    'let hlsProc = null, subProcs = [], hlsToken = "tok", hlsAnnounced = false, hlsGeneration = 1;\n' +
    'let hlsSuspended = false;\n' + // declared by the fix; harmless on the unfixed code
    'let hlsProducer = null, receiverSubtitles = null, hlsPreparation = null, hlsWatch = null, hlsWarned = false;\n' +
    'let hlsDir = null, hlsSubTasks = new Map(), startSubExtract = () => {}, hlsMasterShape = null, hlsFinish = null;\n' +
    'const hlsStartedAt = Date.now(), FFMPEG = "ffmpeg", buildArgs = (m) => [m], myDir = "/x", tok = "tok", input = "/in.mkv";\n' +
    'let settled = false, triedFallback = false, producerExit = null;\n' +
    'const sourceAudio = null, opts = null, info = null, timelineOrigin = 0, allSubSources = [];\n' +
    'const retreatFrom4k = () => false, countSegs = () => 0, ready = () => false, finalizePlaylist = () => {};\n' +
    between('  function cancelHls() {', '  // Pause the AirPlay preparation') +
    between('  function suspendAirplayPrep() {', '  // Only hold a completed preparation') +
    between('        function launch(mode) {', '        const resumeFrom = receiverInputStart();') +
    '\nthis.lan = { launch, cancelHls, suspend: suspendAirplayPrep, resume: resumeAirplayPrep,\n' +
    '  setToken: (t) => { hlsToken = t; } };', ctx);
  ctx.tick = () => { for (const f of [...ticks]) f(); };
  return ctx;
}
const sent = (ctx, pid, sig) => ctx.signals.some(([p, s]) => p === pid && s === sig);

test('a suspended, unannounced preparation is not relaunched as a software transcode by its watchdog', () => {
  const ctx = sandbox();
  ctx.lan.launch('hw');
  const hw = ctx.spawned[0];
  ctx.lan.suspend();
  assert.ok(sent(ctx, hw.pid, 'SIGSTOP'), 'the hw producer is stopped');
  for (let i = 0; i < 12; i++) { ctx.clock.advance(10000); ctx.tick(); } // two minutes of cast
  assert.equal(ctx.spawned.length, 1, 'the watchdog relaunched a producer during the cast: ' +
    ctx.spawned.map((p) => p.args[0]).join(','));
  assert.ok(!sent(ctx, hw.pid, 'SIGKILL'), 'the stopped preparation was killed during the cast');
});

test('resume restores the watchdog with a fresh window, not an instant stall', () => {
  const ctx = sandbox();
  ctx.lan.launch('hw');
  ctx.lan.suspend();
  for (let i = 0; i < 12; i++) { ctx.clock.advance(10000); ctx.tick(); }
  ctx.lan.resume();
  assert.ok(sent(ctx, ctx.spawned[0].pid, 'SIGCONT'));
  ctx.clock.advance(1000); ctx.tick();
  assert.equal(ctx.spawned.length, 1, 'the time spent suspended was counted as a stall');
  ctx.clock.advance(25000); ctx.tick();
  assert.deepEqual(ctx.spawned.map((p) => p.args[0]), ['hw', 'sw'], 'a real stall after resume still falls back');
});

test('a producer spawned while suspended (preparation was still probing) starts stopped', () => {
  const ctx = sandbox();
  ctx.lan.suspend(); // the cast began before the probe finished: nothing to stop yet
  ctx.lan.launch('hw');
  assert.ok(sent(ctx, ctx.spawned[0].pid, 'SIGSTOP'), 'the late producer ran unsuspended through the cast');
  ctx.lan.resume();
  assert.ok(sent(ctx, ctx.spawned[0].pid, 'SIGCONT'));
});

test('a new session after cancelHls is not born suspended', () => {
  const ctx = sandbox();
  ctx.lan.suspend();
  ctx.lan.cancelHls();
  ctx.lan.setToken('tok'); // the next serveHls owns the session again
  ctx.lan.launch('hw');
  assert.ok(!sent(ctx, ctx.spawned[0].pid, 'SIGSTOP'), 'a replacement session (e.g. a receiver cast) was stopped');
});
