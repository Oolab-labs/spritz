'use strict';
// TV v5, step T1 (assessment-2026-12/tv-redesign/v5): the receiver's ground, mark, colour and focus.
// Layout is unchanged here; T2-T4 rebuild the screens on top of these rules. The sizes and colours: tv-one-design.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const css = html.slice(html.indexOf('<style>') + 7, html.indexOf('</style>')).replace(/\/\*[\s\S]*?\*\//g, '');
const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
const tokens = Object.fromEntries([...root.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));

test('the v5 palette lives in :root, on the app ground', () => {
  for (const [k, v] of Object.entries({ '--ground': '#16161c', '--blue': '#0583ff', '--safe': '128px' })) assert.equal(tokens[k], v, k);
  for (const k of ['--ink', '--soft', '--line', '--panel']) assert.ok(tokens[k], k);
  assert.match(tokens['--f'] || '', /^"LG Smart UI"/, 'LG\'s own UI font first');
  assert.ok(rules.some((r) => /^html, body$/.test(r.sel) && /background:\s*var\(--ground\)/.test(r.body)));
});

test('the mark is drawn at size, not the 130px launcher PNG stretched', () => {
  // T1 drew it in CSS; it is now drawn by bubbles.js like the Mac icon (see receiver-mark.test.js).
  assert.doesNotMatch(html, /<img[^>]+largeIcon\.png/);
  assert.match(html, /<canvas id="mark" class="mark"/);
});

test('no decoration bubbles and no glows', () => {
  assert.doesNotMatch(html, /class="deco"/);
  assert.equal(rules.filter((r) => /box-shadow:[^;]*(?<!0 )0 0 1\dpx/.test(r.body)).map((r) => r.sel).length, 0, 'glow shadows');
});

test('blue is only how far something has got: the bars, in the player too (design 2026-12-22)', () => {
  const blue = rules.filter((r) => /var\(--blue\)|#0583ff|#2a96ff|#4da3ff/i.test(r.body) && !r.sel.startsWith(':root')).map((r) => r.sel);
  assert.deepEqual(blue.sort(), ['.bar i', '.play']);
  assert.match(rules.find((r) => r.sel === '.knob').body, /background:\s*(#fff|var\(--ink\))/, 'white is where you are');
});

test('focus is a white fill, everywhere a remote can land', () => {
  const focus = rules.filter((r) => /:focus\b/.test(r.sel));
  assert.ok(focus.length > 0);
  for (const r of focus) {
    if (r.sel === '.icons button:focus b' || r.sel === '#home-more:focus b') continue; // the icon's name under it; the icon itself is filled
    if (/#addr/.test(r.sel)) { assert.match(r.body, /box-shadow:\s*inset 0 0 0 4px var\(--ink\)/, r.sel); continue; } // a field you type in: a white ring
    if (r.sel === '#rail button:focus') { assert.match(r.body, /box-shadow:[^;]*0 0 0 11px var\(--ink\)/, r.sel); continue; } // a picture: a white ring round it
    if (/^\.card button:focus \./.test(r.sel)) { assert.match(r.body, /^\s*color:\s*#444;?\s*$/, r.sel); continue; } // the grey text on the white row
    assert.match(r.body, /background(-color)?:\s*var\(--ink\)/, r.sel);
    assert.match(r.body, /color:\s*var\(--on-ink\)/, r.sel);
  }
});
