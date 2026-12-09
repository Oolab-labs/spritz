'use strict';
// While a held key's seek is pending, paintTrackClass() adds a state class to #track. It was "ghost" — the
// same name as the ghost knob's own rule (.ghost: a 28px circle at left:0 with negative margins), so on the
// LG the whole progress bar became that circle at the left edge for as long as the key was held. The page's
// script tests run without its CSS, so a state class has to be checked against the stylesheet here.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const css = (html.match(/<style>([\s\S]*?)<\/style>/) || [])[1] || '';
const selectors = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]+(?=\{)/g).flatMap((s) => s.split(',')).map((s) => s.trim());

test('the state classes put on #track are not styled on their own', () => {
  const fn = html.match(/function paintTrackClass\(\) \{([^\n]*)\}/);
  assert.ok(fn, 'paintTrackClass not found');
  const states = [...fn[1].matchAll(/'\s+([a-z-]+)'/g)].map((m) => m[1]);
  assert.ok(states.length >= 2, 'expected the ghost and glide states');
  for (const cls of states) {
    // a compound selector that has this class without .track in the same compound restyles the track itself
    const alone = selectors.filter((sel) => sel.split(/\s+|>|\+|~/).some((part) =>
      new RegExp('\\.' + cls + '(?![\\w-])').test(part) && !/\.track(?![\w-])/.test(part)));
    assert.deepEqual(alone, [], `"${cls}" is also styled on its own, so #track would take that style`);
  }
});
