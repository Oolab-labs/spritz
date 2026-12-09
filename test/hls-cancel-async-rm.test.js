'use strict';
// cancelHls runs on the Electron main process at every file switch and stop. The directory it
// discards is a whole remuxed film (-hls_time 2: thousands of segments, GBs), so a synchronous
// recursive remove there blocks IPC, cast control and torrent bookkeeping for the length of the
// unlink walk. The session URL must still die at once, but the walk itself must leave main.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/main/lanserver.js'), 'utf8');

function between(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a, 'source markers moved: ' + start);
  return source.slice(a, b);
}

// Absent on the unfixed code, so the tests fail on their assertions rather than on a marker.
function helperSource() {
  return source.includes('function discardDir(') ? between('function discardDir(', '\n}\n') + '\n}\n' : '';
}

function sandbox() {
  const syncRemoves = [];
  // Real fs, except a synchronous recursive remove is recorded: that is the main-thread stall.
  const sfs = Object.assign({}, fs, {
    rmSync: (p, o) => { syncRemoves.push(p); return fs.rmSync(p, o); },
  });
  const ctx = { fs: sfs, path, clog: () => {}, whoCalled: () => 'test', onAirplayHlsGone: () => {} };
  vm.createContext(ctx);
  vm.runInContext(helperSource() +
    'let hlsProducer = null, receiverSubtitles = null, hlsGeneration = 0, hlsPreparation = null;\n' +
    'let hlsToken = null, hlsStartedAt = 0, hlsAnnounced = false, hlsProc = null, subProcs = [];\n' +
    'let hlsWatch = null, hlsWarned = false, hlsDir = null, hlsSubTasks = new Map();\n' +
    'let startSubExtract = () => {}, hlsMasterShape = null, hlsFinish = null;\n' +
    between('  function cancelHls() {', '  // Pause the AirPlay preparation') +
    '\nthis.cancelHls = cancelHls; this.set = (d, t) => { hlsDir = d; hlsToken = t; }; this.dir = () => hlsDir;', ctx);
  return { ctx, syncRemoves };
}

test('cancelHls discards the session directory without a synchronous recursive remove', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-hls-rm-'));
  try {
    const dir = path.join(root, 'tok123');
    fs.mkdirSync(dir);
    for (let i = 0; i < 50; i++) fs.writeFileSync(path.join(dir, 'seg' + i + '.m4s'), 'x');
    const { ctx, syncRemoves } = sandbox();
    ctx.set(dir, 'tok123');
    ctx.cancelHls();
    assert.deepEqual(syncRemoves, [], 'cancelHls removed the film synchronously on main');
    assert.equal(ctx.dir(), null);
    // The session URL is dead immediately: nothing is left at the session path.
    assert.equal(fs.existsSync(dir), false);
    // And the background remove does finish: no leftovers in the root.
    for (let i = 0; i < 100 && fs.readdirSync(root).length; i++) await new Promise(r => setTimeout(r, 10));
    assert.deepEqual(fs.readdirSync(root), []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('cancelVod discards the session directory without a synchronous recursive remove', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-vod-rm-'));
  try {
    const dir = path.join(root, 'tok456');
    fs.mkdirSync(dir);
    for (let i = 0; i < 50; i++) fs.writeFileSync(path.join(dir, 'v' + i + '.ts'), 'x');
    const syncRemoves = [];
    const sfs = Object.assign({}, fs, { rmSync: (p, o) => { syncRemoves.push(p); return fs.rmSync(p, o); } });
    const ctx = { fs: sfs, path };
    vm.createContext(ctx);
    vm.runInContext(helperSource() +
      'let vod = null;\n' + between('  let vodGen = 0;', '  // Duration and keyframe times') +
      '\nthis.cancelVod = cancelVod; this.set = (v) => { vod = v; };', ctx);
    ctx.set({ dir, procs: new Map(), subProcs: new Map(), waiters: new Map(), subWaiters: new Map() });
    ctx.cancelVod();
    assert.deepEqual(syncRemoves, [], 'cancelVod removed the film synchronously on main');
    assert.equal(fs.existsSync(dir), false);
    for (let i = 0; i < 100 && fs.readdirSync(root).length; i++) await new Promise(r => setTimeout(r, 10));
    assert.deepEqual(fs.readdirSync(root), []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
