'use strict';
// Continue Watching asks main for recents at launch and after every Stop, and main checked each local card's file
// with fs.existsSync on the main thread. A recents entry on a stale SMB/NFS mount or a sleeping disk blocks stat()
// for seconds per entry (up to 12), and main also runs libmpv events, the cast engines and all IPC, so the app
// beachballed. The checks must be asynchronous and bounded, and still hide files that are gone (PR #104).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');

test('the default check does not stat synchronously on the main thread', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-cw-'));
  const here = path.join(dir, 'here.mkv');
  fs.writeFileSync(here, '');
  const realExists = fs.existsSync, realStat = fs.statSync, realAccess = fs.accessSync;
  let syncCalls = 0;
  fs.existsSync = (...a) => { syncCalls++; return realExists(...a); };
  fs.statSync = (...a) => { syncCalls++; return realStat(...a); };
  fs.accessSync = (...a) => { syncCalls++; return realAccess(...a); };
  try {
    delete require.cache[require.resolve('../src/main/recent-files')];
    const { markMissing } = require('../src/main/recent-files');
    const pending = markMissing([{ src: here }, { src: path.join(dir, 'gone.mkv') }, { src: 'magnet:?xt=urn:btih:abc' }]);
    assert.ok(pending && typeof pending.then === 'function', 'markMissing returns a promise');
    const out = await pending;
    assert.deepEqual(out.map((e) => !!e.missing), [false, true, false]);
    assert.equal(syncCalls, 0, 'no synchronous fs call on the main thread');
  } finally {
    Object.assign(fs, { existsSync: realExists, statSync: realStat, accessSync: realAccess });
    delete require.cache[require.resolve('../src/main/recent-files')];
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a check that never answers (dead mount) is bounded and counts as present', async () => {
  const { markMissing } = require('../src/main/recent-files');
  const started = Date.now();
  const out = await markMissing([{ src: '/Volumes/nas/a.mkv' }, { src: '/films/gone.mkv' }],
    (p) => (p.startsWith('/Volumes/nas') ? new Promise(() => {}) : Promise.resolve(false)), 50);
  assert.ok(Date.now() - started < 1000, 'answers within the bound, not when the mount gives up');
  assert.equal(out[0].missing, undefined, 'an unanswered check never hides a card');
  assert.equal(out[1].missing, true, 'a file that is gone is still hidden');
});
