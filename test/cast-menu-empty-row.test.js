'use strict';
const withCastIcons = require('./helpers/cast-icon-stubs');
// rc.19 UX audit #6: with a paired, online Spritz Receiver and no Chromecast or DLNA device, the cast menu showed the
// TV as "ready" and directly under it "No video receivers found" plus two "no TVs replied" lines. The empty row only
// counted Cast/DLNA routes. A listed receiver is a receiver: no empty row, and the per-protocol discovery lines and
// Retry fold behind "Don't see your TV?". With nothing listed at all they stay in full view.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../src/renderer/index.html'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function element(tag) {
  const cls = new Set();
  const el = {
    tagName: String(tag || 'div').toUpperCase(), children: [], title: '', textContent: '', open: false, parent: null,
    get className() { return [...cls].join(' '); }, set className(v) { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => cls.add(c)); },
    classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c),
      toggle: (c, on) => { if (on === undefined ? !cls.has(c) : on) cls.add(c); else cls.delete(c); } },
    appendChild(c) { el.children.push(c); c.parent = el; return c; },
    prepend(c) { el.children.unshift(c); c.parent = el; return c; },
    remove() { if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1); },
    querySelectorAll(sel) { const want = sel.split(',').map((s) => s.trim().split('.')[1]); return el.children.filter((c) => want.some((w) => c.classList.contains(w))); },
    addEventListener() {},
  };
  return el;
}

function harness({ receivers, devices = [] }) {
  const castList = element('ul'), help = element('details');
  const ctx = {
    castList, receiverTargets: receivers, allDevices: () => devices, pickerShown: false,
    castDiscovery: { phase: 'done' }, dlnaDiscovery: { phase: 'done' },
    document: { createElement: element, getElementById: (id) => (id === 'cast-help' ? help : null) },
  };
  vm.createContext(withCastIcons(ctx));
  vm.runInContext(slice('function renderCastMenu() {', '\n// A line under each track menu'), ctx);
  vm.runInContext('renderCastMenu()', ctx);
  return { ctx, castList, help, empty: () => castList.children.find((c) => c.classList.contains('cast-empty')) };
}

test('an online Spritz Receiver in the list means no "No video receivers found" row', () => {
  const h = harness({ receivers: [{ id: 'lg-1', name: 'webOS TV', status: 'online' }] });
  assert.equal(h.empty(), undefined);
});

test('with a receiver listed, the discovery lines and Retry fold behind "Don’t see your TV?"', () => {
  const h = harness({ receivers: [{ id: 'lg-1', name: 'webOS TV', status: 'online' }] });
  assert.equal(h.help.classList.contains('nothing-listed'), false, 'the disclosure is collapsible');
  assert.equal(h.help.open, false, 'and starts closed');
  const block = html.slice(html.indexOf('<details'), html.indexOf('</details>'));
  assert.match(block, /id="cast-help"/);
  assert.match(block, /<summary[^>]*>Don’t see your TV\?<\/summary>/);
  assert.match(block, /id="cast-discovery"/);
  assert.match(block, /id="cast-discovery-retry"/);
});

test('a listed Cast or DLNA device also folds the discovery lines away', () => {
  const h = harness({ receivers: [], devices: [{ name: 'Living room', detail: 'Google Cast', kind: 'cast' }] });
  assert.equal(h.empty(), undefined);
  assert.equal(h.help.classList.contains('nothing-listed'), false);
});

test('nothing listed: the empty row and the discovery lines stay in full view', () => {
  const h = harness({ receivers: [] });
  assert.ok(h.empty(), 'the empty row is shown');
  assert.equal(h.empty().textContent, 'No video receivers found');
  assert.equal(h.help.classList.contains('nothing-listed'), true);
  assert.equal(h.help.open, true, 'discovery lines and Retry are visible without a click');
});

test('a re-render while something is listed does not close a disclosure the person opened', () => {
  const h = harness({ receivers: [{ id: 'lg-1', name: 'webOS TV', status: 'online' }] });
  h.help.open = true;
  vm.runInContext('renderCastMenu()', h.ctx);
  assert.equal(h.help.open, true);
});
