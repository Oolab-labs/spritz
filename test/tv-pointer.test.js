'use strict';
// Magic Remote pointer (mockups next-ui `ptr-seek`, `ptr-error`, `ptr-overlay`). Hover on a button was a 7% white tint
// on an 8% button, so nothing showed where the pointer was; the progress bar could not be clicked. Now hover moves
// focus (the white fill everywhere), and over the bar it grows, a tick and a time tip follow, and a click seeks there.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const P = require('../webos-receiver/pointer-seek');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

test('where the pointer is on the bar, as a time and a difference', () => {
  assert.deepEqual(P.at(760, 100, 1000, 2520, 1620), { time: 1663.2, pct: 66, delta: 43.2 });
  assert.deepEqual(P.at(50, 100, 1000, 2520, 0), { time: 0, pct: 0, delta: 0 }, 'left of the bar is the start');
  assert.deepEqual(P.at(2000, 100, 1000, 100, 50), { time: 100, pct: 100, delta: 50 }, 'right of it is the end');
  assert.equal(P.at(500, 100, 1000, null, 0), null, 'no duration, no seek');
  assert.equal(P.at(500, 100, 0, 100, 0), null);
  assert.equal(P.signed(709, (s) => '11:49'), '+11:49');
  assert.equal(P.signed(-65, (s) => String(s)), '−65');
  assert.equal(P.signed(0.4, (s) => String(s)), '');
});

test('the bar has a hover tick and tip, and click seeks', () => {
  assert.match(html, /<script src="pointer-seek\.js"><\/script>/);
  assert.match(html, /<div id="hov" aria-hidden="true"><\/div><div id="htip" aria-hidden="true"><span id="htip-at"><\/span><small id="htip-by"><\/small><\/div>/);
  assert.match(html, /#track\.hot \{ cursor: pointer; \}/);
  assert.match(html, /el\('track'\)\.addEventListener\('click', function \(e\) \{/);
  const f = html.slice(html.indexOf("el('track').addEventListener('click'"), html.indexOf("el('track').addEventListener('click'") + 400);
  assert.match(f, /seekTo\(h\.time\)/);
  assert.match(html, /el\('track'\)\.addEventListener\('mouseleave', /);
});

test('hover is focus: the tint is gone and a pointer over a button focuses it', () => {
  assert.doesNotMatch(html, /button:hover \{ background-color: rgba\(255,255,255,\.07\); \}/);
  assert.match(html, /document\.addEventListener\('mouseover', function \(e\) \{/);
  const f = html.slice(html.indexOf("document.addEventListener('mouseover'"), html.indexOf("document.addEventListener('mouseover'") + 300);
  assert.match(f, /t\.tagName === 'BUTTON'/);
  assert.match(f, /t\.focus\(\)/);
});
