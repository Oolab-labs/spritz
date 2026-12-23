'use strict';
// rc19 stability hunt 2026-12-09. A torrent's playable files are natural-sorted twice when metadata arrives: in main
// (torrent.js natSort) and again in the renderer (onMetadata). Both sorted with localeCompare(b, undefined, options),
// and V8 only caches the collator when locales and options are both undefined, so every comparison built a fresh ICU
// collator: ~10k of them per sort for a 1,000-episode pack (measured 25 ms vs 1 ms with one shared Intl.Collator, per
// sort, per process). The order must stay exactly what it was: main is case/accent-insensitive, the renderer is not.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const torrentSrc = fs.readFileSync(path.join(__dirname, '../src/main/torrent.js'), 'utf8');
const rendererSrc = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');

const NAMES = ['Show S01E10.mkv', 'show s01e2.mkv', 'Show S01E1.mkv', 'Show S01E03.mkv', 'Ébauche 2.mp4',
  'ebauche 10.mp4', 'Ebauche 1.mp4', 'Show S01E2.mkv', 'Show S02E1.mkv', 'a.mkv', 'A.mkv', 'Á.mkv'];

// Since 2026-12-23 both sort through one rule, src/renderer/pack-order.js (folder first, then name), with the order of
// names the window's list always had.
const orderSrc = fs.readFileSync(path.join(__dirname, '../src/renderer/pack-order.js'), 'utf8');
function sandbox() {
  const calls = { localeCompare: 0 };
  const ctx = vm.createContext({ Intl, __count: () => calls.localeCompare++, module: { exports: {} } });
  vm.runInContext('const lc = String.prototype.localeCompare; String.prototype.localeCompare = function (...a) { __count(); return lc.apply(this, a); };', ctx);
  vm.runInContext(orderSrc, ctx);
  ctx.require = () => ctx.module.exports; ctx.SpritzPackOrder = ctx.module.exports;
  return { ctx, calls };
}
const EXPECTED = (names) => names.slice().sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

test('main: torrent natSort sorts through the shared rule, with no collator built per comparison', () => {
  const line = torrentSrc.match(/^\s*const natSort = [^\n]*;.*$/m);
  assert.ok(line, 'natSort exists');
  const { ctx, calls } = sandbox();
  vm.runInContext(line[0], ctx);
  const sorted = vm.runInContext('(f) => f.slice().sort(natSort).map((x) => x.name)', ctx)(NAMES.map((name) => ({ name })));
  assert.equal(calls.localeCompare, 0, 'no localeCompare-with-options per comparison');
  assert.deepEqual([...sorted], EXPECTED(NAMES));
});

test('renderer: onMetadata sorts playable files through the same rule and keeps the natural order of names', () => {
  const stmt = rendererSrc.match(/const playable = \(m\.files \|\| \[\]\)\.filter\(\(f\) => f\.playable\)[\s\S]*?;.*\n/);
  assert.ok(stmt, 'onMetadata playable sort exists');
  const { ctx, calls } = sandbox();
  const m = { files: NAMES.map((name, index) => ({ name, index, playable: index !== 4 })) };
  const sorted = vm.runInContext('(m) => { ' + stmt[0] + ' return playable.map((f) => f.name); }', ctx)(m);
  assert.equal(calls.localeCompare, 0, 'no localeCompare-with-options per comparison');
  assert.deepEqual([...sorted], EXPECTED(NAMES.filter((_, i) => i !== 4)));
});
