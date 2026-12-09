'use strict';
// cancelHls/cancelVod already discard a session directory off the main thread (discardDir). Two
// other recursive removes of the same kind of directory still walked it synchronously on Electron's
// main process:
//
//   - serveHls's pre-ready retry (4K retreat, or the one software fallback) wiped and recreated the
//     session directory. ready() can demand that the playlist cover a resume position, and the
//     producer always starts at 0, so a resume deep into a film fails over with a directory that can
//     already hold hundreds or thousands of segments.
//   - sweepDeadOwners at construction deletes a crashed session's whole owner root — roughly the size
//     of the film — before the window has come up.
//
// Both must leave main. The retry must still hand the relaunch an empty directory at the same path.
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
const fn = (name) => between('function ' + name + '(', '\n}\n') + '\n}\n';

function recordingFs(overrides) {
  const syncRemoves = [];
  const sfs = Object.assign({}, fs, {
    rmSync: (p, o) => { syncRemoves.push(p); return fs.rmSync(p, o); },
  }, overrides || {});
  return { sfs, syncRemoves };
}

async function settle(check) {
  for (let i = 0; i < 200 && !check(); i++) await new Promise(r => setTimeout(r, 10));
}

function filmDir(root, name, n) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  for (let i = 0; i < n; i++) fs.writeFileSync(path.join(dir, 'seg' + i + '.m4s'), 'x');
  return dir;
}

// The real fail() closure from serveHls, with its free variables stubbed.
function failSandbox(sfs, { myDir, mode, retreat }) {
  const launches = [];
  const ctx = {
    fs: sfs, path, clog: () => {}, clearInterval: () => {}, launches,
    launchSeen: null,
  };
  vm.createContext(ctx);
  vm.runInContext(fn('discardDir') +
    'let settled = false, triedFallback = false, hlsProc = null, ff = null, tick = null, sourceAudio = null;\n' +
    'const hlsToken = "tok", tok = "tok", hlsStartedAt = 0, firstSegmentMs = null, lastSegs = 0, lastProgressAt = 0;\n' +
    'const preparationDiagnostics = { summarize: () => ({}) };\n' +
    'const myDir = ' + JSON.stringify(myDir) + ', mode = ' + JSON.stringify(mode) + ';\n' +
    'const retreatFrom4k = () => ' + (retreat ? 'true' : 'false') + ';\n' +
    'const cancelHls = () => {}, cb = () => {};\n' +
    // What the relaunched ffmpeg would find at the session path the moment it starts.
    'const launch = (m) => launches.push({ mode: m, entries: fs.existsSync(myDir) ? fs.readdirSync(myDir) : null });\n' +
    '          ' + between('const fail = (reason, code, signal) => {', '          const tick = setInterval') +
    '\nthis.fail = fail;', ctx);
  return ctx;
}

for (const [label, mode, retreat] of [['software fallback', 'hw', false], ['4K retreat', 'copy', true]]) {
  test('serveHls ' + label + ' discards the old segments without a synchronous recursive remove', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-retry-rm-'));
    try {
      const myDir = filmDir(root, 'tok', 300);
      const { sfs, syncRemoves } = recordingFs();
      const ctx = failSandbox(sfs, { myDir, mode, retreat });
      ctx.fail('no-segment-progress');
      assert.deepEqual(syncRemoves, [], 'the retry removed the session directory synchronously on main');
      assert.equal(ctx.launches.length, 1, 'the retry relaunched');
      assert.deepEqual(ctx.launches[0].entries, [], 'the relaunch must start in an empty directory at the same path');
      // The old segments are collected in the background, and the fresh directory is NOT.
      await settle(() => fs.readdirSync(root).length === 1);
      assert.deepEqual(fs.readdirSync(root), ['tok']);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
}

test('serveHls retry: if the rename fails, the fresh directory is not deleted under the relaunch', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-retry-rm-'));
  try {
    const myDir = filmDir(root, 'tok', 5);
    const { sfs } = recordingFs({ renameSync: () => { throw Object.assign(new Error('EXDEV'), { code: 'EXDEV' }); } });
    const ctx = failSandbox(sfs, { myDir, mode: 'hw', retreat: false });
    ctx.fail('producer-exit');
    assert.deepEqual(ctx.launches[0].entries, []);
    fs.writeFileSync(path.join(myDir, 'seg0.m4s'), 'new'); // the relaunch's first segment
    await new Promise(r => setTimeout(r, 200));
    assert.equal(fs.existsSync(path.join(myDir, 'seg0.m4s')), true, 'a background remove took the relaunch\'s segments');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('sweepDeadOwners removes a dead owner root without a synchronous recursive remove', async () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-sweep-rm-'));
  try {
    const dead = filmDir(parent, '2147483647-deadbeef', 300);
    const live = filmDir(parent, process.pid + '-0badc0de', 1);
    const { sfs, syncRemoves } = recordingFs();
    const ctx = { fs: sfs, path, process };
    vm.createContext(ctx);
    vm.runInContext(fn('ownerAlive') + fn('sweepDeadOwners') + 'this.sweep = sweepDeadOwners;', ctx);
    ctx.sweep(parent);
    assert.deepEqual(syncRemoves, [], 'startup swept a dead owner\'s film synchronously on main');
    await settle(() => !fs.existsSync(dead));
    assert.equal(fs.existsSync(dead), false, 'the dead owner\'s root is still collected');
    assert.equal(fs.existsSync(live), true, 'a live owner\'s root is left alone');
    // Nothing renamed out of the sweep's reach: a root whose remove is interrupted must still parse
    // as a dead owner at the next launch.
    assert.deepEqual(fs.readdirSync(parent), [path.basename(live)]);
  } finally { fs.rmSync(parent, { recursive: true, force: true }); }
});
