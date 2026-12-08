'use strict';
// Seen 2026-12-08 while checking #98: with Settings open, Tab started on the window buttons and the home screen
// behind the dialog, and left the dialog after Done. The dialogs are aria-modal, so the page behind them must
// not be reachable by keyboard: Tab and Shift-Tab wrap inside the open dialog.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');

function body(name) {
  const start = src.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name + ' exists');
  let depth = 0, i = src.indexOf('{', start);
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) break; }
  return src.slice(start, i + 1);
}

function el(id, { shown = true, disabled = false } = {}) {
  return { id, disabled, getClientRects: () => (shown ? [{}] : []), focus() { ctx.document.activeElement = this; } };
}
let ctx;
function page(active, { open = true } = {}) {
  const controls = [el('set-interp'), el('set-anime4k'), el('row-hidden', { shown: false }), el('off', { disabled: true }), el('settings-close')];
  const modal = { classList: { contains: (c) => c === 'hidden' && !open }, querySelectorAll: () => controls };
  const behind = el('wc-close');
  ctx = { document: { activeElement: active === 'behind' ? behind : controls.find((c) => c.id === active) || null,
    querySelectorAll: () => [modal] } };
  vm.createContext(ctx);
  vm.runInContext(body('modalFocusables') + '\n' + body('trapModalTab'), ctx);
  return ctx;
}
const tab = (shiftKey = false) => { const e = { key: 'Tab', shiftKey, prevented: false, preventDefault() { this.prevented = true; } }; ctx.trapModalTab(e); return e; };

test('Tab from the page behind an open dialog goes into the dialog', () => {
  page('behind');
  assert.equal(tab().prevented, true);
  assert.equal(ctx.document.activeElement.id, 'set-interp');
});

test('Tab after the last control wraps to the first, Shift-Tab before the first wraps to the last', () => {
  page('settings-close');
  tab();
  assert.equal(ctx.document.activeElement.id, 'set-interp');
  page('set-interp');
  tab(true);
  assert.equal(ctx.document.activeElement.id, 'settings-close', 'hidden and disabled controls are skipped');
});

test('inside the dialog, Tab is left to the browser', () => {
  page('set-interp');
  assert.equal(tab().prevented, false);
});

test('no open dialog, no change', () => {
  page('behind', { open: false });
  assert.equal(tab().prevented, false);
});

test('the handler is installed for the whole page, and Settings gives focus back when it closes', () => {
  assert.match(src, /document\.addEventListener\('keydown', trapModalTab, true\)/);
  assert.match(body('openSettings'), /settingsReturn = document\.activeElement/);
  assert.match(body('closeSettings'), /settingsReturn[\s\S]*\.focus\(\)/);
});
