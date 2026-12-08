'use strict';
// UI polish 2026-12-08, P-1 and P-2: white button labels must meet WCAG AA (4.5:1) on every state. Resume and the
// hover of every primary button used the bright accents (#0583ff 3.7:1, #2a93ff 3.1:1, #1a78ec 4.25:1), and Up
// Next's countdown filled the Play now button with the accent, so the label ended on 3.7:1.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const css = fs.readFileSync(path.join(__dirname, '../src/renderer/player.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
const token = (n) => (root.match(new RegExp(n.replace(/-/g, '\\-') + ':\\s*([^;]+);')) || [])[1];
const resolve = (v) => { v = v.trim(); const m = v.match(/^var\((--[\w-]+)\)$/); return m ? resolve(token(m[1])) : v; };
const lum = (hex) => { const n = hex.replace('#', ''); return [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255)
  .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0); };
const onWhite = (hex) => 1.05 / (lum(hex) + 0.05);
function bg(selector) {
  const at = css.indexOf('\n' + selector + ' {');
  assert.notEqual(at, -1, selector + ' exists');
  const rule = css.slice(at, css.indexOf('}', at));
  const m = rule.match(/background:\s*([^;}]+)/);
  assert.ok(m, selector + ' sets a background');
  return resolve(m[1]);
}

test('white labels on primary buttons are AA at rest and on hover', () => {
  for (const sel of ['#resume-btn', '#resume-btn:hover', '.btn.primary', '.btn.primary:hover', '.upnext-b.primary', '.upnext-b.primary:hover']) {
    const c = bg(sel);
    assert.ok(onWhite(c) >= 4.5, `${sel}: white on ${c} is ${onWhite(c).toFixed(2)}:1`);
  }
});

test('a hover is a visible change, not the rest colour again', () => {
  assert.notEqual(bg('.upnext-b.primary:hover'), bg('.upnext-b.primary'));
  assert.notEqual(bg('#resume-btn:hover'), bg('#resume-btn'));
});

test("Up Next's countdown runs along the bottom edge, not behind the label", () => {
  const at = css.indexOf('\n.upnext-fill {');
  const rule = css.slice(at, css.indexOf('}', at));
  const h = rule.match(/height:\s*(\d+)px/);
  assert.ok(h && Number(h[1]) <= 4, 'a thin bar: ' + rule);
  assert.match(rule, /inset:\s*auto auto 0 0/);
});
