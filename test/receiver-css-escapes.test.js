'use strict';
// A literal "\n" pasted into the receiver's <style> is not a newline to CSS: it escapes to the letter
// "n", so the selector after it becomes "n #something" and silently never matches. Three rules were
// dead this way (track-option focus fill, hiding empty track details, #ui stacking).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const css = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));

test('receiver CSS has no literal backslash-n sequences', () => {
  const lines = css.split('\n').map((l, i) => [i, l]).filter(([, l]) => l.includes('\\n'));
  assert.deepEqual(lines.map(([i, l]) => `${i}: ${l.trim().slice(0, 60)}`), []);
});

for (const rule of ['.card button:focus {', '.track-state:empty, .track-detail:empty {', '#stage.controls #notices {']) {
  test(`"${rule}" starts on its own line`, () => {
    assert.ok(css.split('\n').some((l) => l.trim().startsWith(rule)), `no line starts with ${rule}`);
  });
}
