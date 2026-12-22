'use strict';
// rc19 stability hunt 2026-12-09. At the end of every local episode with no queue left, askFolderNext asks main for
// fs:siblings. The handler listed the folder with readdirSync on the main thread (seconds on an SMB share, with libmpv
// events, casts and all IPC frozen behind it) and sorted with localeCompare(b, undefined, options), which builds a
// fresh ICU collator on every comparison: thousands of them for a Downloads folder, right at the episode hand-off.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const { nextInSeries, previousInFolder } = require('../src/main/series-next');

function handler() {
  // The handler is a one-liner over siblingsOf(), which "Up next" on the TV shares (receiver-last.choose()).
  assert.match(src, /ipcMain\.handle\('fs:siblings', \(_e, \{ path: p \} = \{\}\) => siblingsOf\(p\)\);/);
  const start = src.indexOf('async function siblingsOf(');
  assert.notEqual(start, -1, 'the fs:siblings lookup exists');
  let depth = 0, i = src.indexOf('{', start);
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) break; }
  return src.slice(start, i + 1);
}

const FILES = ['Show S01E10.mkv', 'notes.txt', 'show s01e2.mkv', 'Show S01E1.mkv', 'Show S01E03.mkv', 'Ébauche.mp4', 'cover.jpg'];

function run(files) {
  const calls = { sync: 0, async: 0, localeCompare: 0 };
  const ctx = {
    path, nextInSeries, previousInFolder, Intl,
    fs: {
      readdirSync() { calls.sync++; return files.slice(); },
      promises: { readdir: async () => { calls.async++; return files.slice(); } },
    },
  };
  vm.createContext(ctx);
  // Count per-comparison collator construction: localeCompare with options on the sandbox's own strings.
  vm.runInContext('const lc = String.prototype.localeCompare; String.prototype.localeCompare = function (...a) { __count(); return lc.apply(this, a); };', Object.assign(ctx, { __count: () => calls.localeCompare++ }));
  // Mirror the module-scope declarations the handler may rely on.
  const collator = src.match(/^const (\w+) = new Intl\.Collator\([^\n]*\);/m);
  if (collator) vm.runInContext(collator[0], ctx);
  const fn = vm.runInContext('(' + handler() + ')', ctx);
  return { calls, result: fn('/media/Show/Show S01E03.mkv') };
}

test('fs:siblings lists the folder without blocking the main thread', async () => {
  const { calls, result } = run(FILES);
  const info = await result;
  assert.equal(calls.sync, 0, 'readdirSync must not run on the main thread');
  assert.equal(calls.async, 1, 'the listing comes from fs.promises.readdir');
  assert.ok(info && info.files, 'still answers');
});

test('fs:siblings sorts with one shared collator and keeps the same episode order', async () => {
  const { calls, result } = run(FILES);
  const info = await result;
  assert.equal(calls.localeCompare, 0, 'no localeCompare-with-options per comparison');
  const expected = FILES.filter((f) => /\.(mkv|mp4)$/.test(f))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  assert.deepEqual([...info.files], expected);
  assert.equal(info.index, expected.indexOf('Show S01E03.mkv'));
  assert.equal(info.dir, '/media/Show');
  assert.equal(info.next, path.join('/media/Show', nextInSeries(expected, 'Show S01E03.mkv')));
  assert.equal(info.prev, path.join('/media/Show', 'show s01e2.mkv'));
});

test('fs:siblings answers null when the folder cannot be read', async () => {
  const ctx = { path, nextInSeries, previousInFolder, Intl, fs: {
    readdirSync() { throw new Error('EACCES'); },
    promises: { readdir: async () => { throw new Error('EACCES'); } } } };
  vm.createContext(ctx);
  const collator = src.match(/^const (\w+) = new Intl\.Collator\([^\n]*\);/m);
  if (collator) vm.runInContext(collator[0], ctx);
  let asked = 0; ctx.fs.promises.readdir = async () => { asked++; throw new Error('EACCES'); };
  const fn = vm.runInContext('(' + handler() + ')', ctx);
  assert.equal(await fn('/gone/x.mkv'), null);
  assert.equal(asked, 1, 'it did try the folder');
});
