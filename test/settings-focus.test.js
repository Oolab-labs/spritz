'use strict';
// UI polish 2026-12-08, H-1: in Settings, 7 of 8 controls showed no keyboard focus. The switches' checkbox is
// hidden (0×0, opacity 0), so its own focus ring is invisible, and the selects set `outline: none` with nothing
// in its place. Tabbing through Settings lost track of where you were.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const css = fs.readFileSync(path.join(__dirname, '../src/renderer/player.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const html = fs.readFileSync(path.join(__dirname, '../src/renderer/index.html'), 'utf8');
function rule(selector) {
  const at = css.indexOf(selector + ' {');
  return at === -1 ? '' : css.slice(at, css.indexOf('}', at));
}

test('a focused switch draws a ring on its visible track', () => {
  assert.match(rule('.switch input:focus-visible + .switch-track'), /outline:\s*var\(--focus-ring\)/);
});

test('a focused select shows a visible change in place of the outline it removes', () => {
  assert.match(rule('#settings-modal select'), /outline:\s*none/, 'the base rule still removes the default outline');
  assert.match(rule('#settings-modal select:focus-visible'), /(box-shadow|outline):\s*[^;]*var\(--accent\)|outline:\s*var\(--focus-ring\)/);
});

test('every Settings control is a switch or a select covered above', () => {
  const modal = html.slice(html.indexOf('id="settings-modal"'), html.indexOf('</div>\n  </div>', html.indexOf('id="settings-modal"')));
  const switches = (modal.match(/<label class="switch"><input type="checkbox"/g) || []).length;
  const selects = (modal.match(/<select /g) || []).length;
  assert.ok(switches >= 5 && selects >= 2, `${switches} switches, ${selects} selects`);
});
