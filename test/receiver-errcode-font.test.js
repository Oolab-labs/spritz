'use strict';
// rc.19 UI polish round (2026-12-08): the "Spritz stopped" line (#92) was meant to read as plain text, not as an
// error code, but its rule was `font: 500 28px/1.4 inherit`. `inherit` cannot be a font family inside the `font`
// shorthand, so the whole declaration was invalid and dropped, and the line kept the monospace error-code font.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const css = source.slice(source.indexOf('<style'), source.indexOf('</style>'));

test('no font shorthand uses a CSS-wide keyword as its family (that drops the whole declaration)', () => {
  for (const m of css.matchAll(/(?:^|[;{\s])font:\s*([^;}]+)/g)) {
    const words = m[1].trim().split(/\s+/);
    assert.equal(words.length > 1 && /^(inherit|initial|unset|revert)$/.test(words[words.length - 1]), false, 'font: ' + m[1]);
  }
});

test('the plain "Spritz stopped" line leaves the monospace font and sets its own size and weight', () => {
  const rule = (css.match(/\.errcode\.plain\s*\{([^}]*)\}/) || [])[1] || '';
  assert.match(rule, /font-family:\s*inherit/);
  assert.match(rule, /font-size:\s*28px/);
  assert.match(rule, /font-weight:\s*500/);
});
