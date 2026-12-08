'use strict';
// M1 step 2: the scale. #72 moved every value into :root unchanged. This step collapses the
// near-duplicates into one scale: four text greys, two radii plus a pill, and one type ramp. A new
// token outside the scale, or a grey too faint to read, fails here rather than in a screenshot.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const css = fs.readFileSync(path.join(__dirname, '../src/renderer/player.css'), 'utf8');
const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
const tokens = Object.fromEntries([...root.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const names = (prefix) => Object.keys(tokens).filter((n) => n.startsWith(prefix)).sort();

test('radii are 6, 10 and a pill', () => {
  assert.deepEqual(names('--r-'), ['--r-10', '--r-6', '--r-pill']);
  assert.equal(tokens['--r-6'], '6px');
  assert.equal(tokens['--r-10'], '10px');
});

test('type sizes are one ramp, and each token is named for its size', () => {
  assert.deepEqual(names('--fs-').map((n) => tokens[n]).sort((a, b) => parseInt(a) - parseInt(b)),
    ['11px', '12px', '13px', '15px', '20px', '26px', '56px']);
  for (const n of names('--fs-')) assert.equal(tokens[n], n.slice(5) + 'px', n);
});

test('text is four greys, and every grey reads at 4.5:1 on the app surface and on glass', () => {
  const greys = ['--text', '--text-3', '--text-muted', '--text-faint'];
  for (const gone of ['--text-2', '--text-cast', '--text-card', '--text-muted-2', '--text-desc', '--text-placeholder',
    '--text-sep', '--text-remove', '--text-action', '--text-action-hover']) assert.equal(tokens[gone], undefined, gone);
  const lum = (hex) => {
    const c = hex.replace('#', '').match(/../g).map((h) => parseInt(h, 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  // the glass tint without the video behind it (rgba(28,28,36,.55) at full opacity) is the lightest it gets
  for (const bg of [tokens['--surface'], '#1c1c24'])
    for (const g of greys) assert.ok(ratio(tokens[g], bg) >= 4.5, `${g} ${tokens[g]} on ${bg}: ${ratio(tokens[g], bg).toFixed(2)}`);
});

test('one focus colour, and cards are flat', () => {
  assert.equal(tokens['--focus-pair'], undefined);
  assert.equal(tokens['--focus-airplay'], undefined);
  assert.doesNotMatch(css, /linear-gradient\(135deg, var\(--card/);
  assert.equal(tokens['--card'], '#18181f');
});
