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

test('neither line is monospace, and the plain one is the larger of the two', () => {
  const rule = (sel) => (css.match(new RegExp('\\n\\s*' + sel.replace(/\./g, '\\.') + '\\s*\\{([^}]*)\\}')) || [])[1] || '';
  assert.match(rule('.errcode'), /font-size:\s*var\(--t4\)/);
  assert.match(rule('.errcode.plain'), /font-size:\s*var\(--t3\)/);
  for (const sel of ['.errcode', '.errcode.plain']) assert.doesNotMatch(rule(sel), /monospace|font-family/, sel);
});
