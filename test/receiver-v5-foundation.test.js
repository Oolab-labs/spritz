'use strict';
// TV v5, step T1 (assessment-2026-12/tv-redesign/v5): the receiver's ground, mark, colour and focus.
// Layout is unchanged here; T2-T4 rebuild the screens on top of these rules.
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
  for (const k of ['--ink', '--ink2', '--ink3', '--line']) assert.ok(tokens[k], k);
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
  assert.equal(rules.filter((r) => /box-shadow:[^;]*0 0 1\dpx/.test(r.body)).map((r) => r.sel).length, 0, 'glow shadows');
});

test('blue is only the code timer, the Up Next countdown and the Ready card; the player bar is white (mockup up-to-par)', () => {
  const blue = rules.filter((r) => /var\(--blue\)|#0583ff|#2a96ff|#4da3ff/i.test(r.body) && !r.sel.startsWith(':root')).map((r) => r.sel);
  assert.deepEqual(blue.filter((s) => !['#codebar i', '.sheet .check', '#upnext-bar i', '#carry .p i'].includes(s)), []);
  assert.match(rules.find((r) => r.sel === '.play').body, /background:\s*#fff/, 'white means where you are');
});

test('focus is a white fill, everywhere a remote can land', () => {
  const focus = rules.filter((r) => /:focus\b/.test(r.sel));
  assert.ok(focus.length > 0);
  for (const r of focus) {
    if (r.sel === '.icons button:focus b') continue; // the icon's name under it; the icon itself is filled
    if (/#addr/.test(r.sel)) { assert.match(r.body, /border-color:\s*var\(--ink\)/, r.sel); continue; }
    // The audio & subtitles panel: bold white text and a bar, not a fill (mockup tracks-minimal, 2026-12-21).
    // The Episodes sheet (2026-12-21) uses the same look.
    if (/#(track|ep)-panel \.list button:focus::before/.test(r.sel)) { assert.match(r.body, /background:\s*var\(--ink\)/, r.sel); continue; }
    if (/#(track|ep)-panel \.list button:focus/.test(r.sel)) { assert.match(r.body, /font-weight:\s*700/, r.sel); continue; }
    assert.match(r.body, /background(-color)?:\s*var\(--ink\)/, r.sel);
    assert.match(r.body, /color:\s*var\(--on-ink\)/, r.sel);
  }
});
