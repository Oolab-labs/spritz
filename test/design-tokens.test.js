'use strict';
// M1 (visual scope): the Mac app's colours, type sizes and radii live in one set of tokens in :root, so
// a design change is a change of values in one place. This first step moved every value there unchanged
// (the near-duplicates stay separate tokens until the scale lands). These keep it that way: a raw value
// written outside :root is a value the scale will not reach.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const css = fs.readFileSync(path.join(__dirname, '../src/renderer/player.css'), 'utf8');
const rootEnd = css.indexOf('}', css.indexOf(':root {'));
const root = css.slice(css.indexOf(':root {'), rootEnd), rest = css.slice(rootEnd + 1);
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

test('no colour is written outside :root', () => {
  assert.deepEqual(strip(rest).match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g) || [], []);
});

test('no font size or radius is written outside :root', () => {
  const body = strip(rest);
  assert.deepEqual(body.match(/font-size:\s*\d+px|font:\s*(?:\d00\s+)?\d+px/g) || [], []);
  assert.deepEqual((body.match(/border-radius:[^;}]+/g) || []).filter((d) => /\d+px/.test(d)), []);
});

test('every token used is defined', () => {
  const defined = new Set([...root.matchAll(/(--[\w-]+):/g)].map((m) => m[1]));
  const runtime = new Set(['--p']); // set from JS on the sliders
  const used = new Set([...css.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]));
  assert.deepEqual([...used].filter((n) => !defined.has(n) && !runtime.has(n)), []);
});

test('glass is one material, with a solid fallback under Reduce Transparency', () => {
  const uses = strip(rest).match(/(?<!-webkit-)backdrop-filter:\s*var\(--glass-blur\)/g) || [];
  assert.equal(uses.length, 1, 'one rule carries the glass recipe');
  assert.equal((strip(rest).match(/(?<!-webkit-)backdrop-filter:\s*blur/g) || []).length, 1, 'only the old menu blur is left (C17 removes it)');
  assert.match(rest, /@media \(prefers-reduced-transparency: reduce\) \{ \.handback, \.upnext, \.nextep \{ background: var\(--glass-solid\)/);
});
