'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/main/lanserver.js'), 'utf8');
const start = source.indexOf('  function resolveOrigin(e, from, cb)');
const body = source.slice(start, source.indexOf('\n  }\n', start) + 4);

function load(removed, keyframe) {
  const ctx = {
    clog() {}, FFPROBE: 'ffprobe', keyframeProbeArgs: () => [],
    lastKeyframeAtOrBefore: () => keyframe,
    fs: { unlinkSync: (f) => removed.push(f), unlink: (f, cb) => { removed.push(f); if (cb) cb(null); } },
    spawn: () => {
      const on = (ev, fn) => { if (ev === 'close') setImmediate(fn); };
      return { stdout: { on() {} }, stderr: { on() {} }, on };
    },
  };
  vm.createContext(ctx); vm.runInContext(body, ctx);
  return ctx;
}

// A cast restarted from a new position whose keyframe differs drops the old origin's cues. cancelMkv
// only unlinks what the current map still names, so dropping the map without unlinking leaked every
// .vtt cut for the old origin into remuxRoot/subs until quit.
test('a new stream origin deletes the subtitle files cut for the old one', async () => {
  const removed = [];
  const ctx = load(removed, 300);
  const e = { input: 'x.mkv', origin: 100, originAt: 102, subCache: { eng: '/subs/a.vtt', fre: '/subs/b.vtt' } };
  const o = await new Promise((r) => ctx.resolveOrigin(e, 302, r));
  assert.equal(o, 300);
  assert.deepEqual(Object.keys(e.subCache), []);
  assert.deepEqual(removed.sort(), ['/subs/a.vtt', '/subs/b.vtt']);
});

test('the same origin keeps its subtitle files', async () => {
  const removed = [];
  const ctx = load(removed, 100);
  const e = { input: 'x.mkv', origin: 100, originAt: 102, subCache: { eng: '/subs/a.vtt' } };
  await new Promise((r) => ctx.resolveOrigin(e, 103, r));
  assert.deepEqual(e.subCache, { eng: '/subs/a.vtt' });
  assert.deepEqual(removed, []);
});
