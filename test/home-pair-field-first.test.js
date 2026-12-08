'use strict';
// rc.19 UX audit #7: when a TV asked to pair, the code field appeared at the bottom of the home screen, under the
// discovery lines and Retry, labelled only with the TV's name and "Code". The empty state meanwhile said "type its
// code here" where there was no field. The request now leads #devices with a heading that says what is happening,
// the field takes focus once when it appears, and the empty state says what the person will actually see.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../src/renderer/index.html'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };
const devicesBlock = () => { const a = html.indexOf('<div id="devices">'); assert.ok(a >= 0); return html.slice(a, html.indexOf('<div id="continue-watching"', a)); };

function element(id) {
  const cls = new Set();
  return { id, children: [], textContent: '', dataset: {}, focusCount: 0,
    classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c),
      toggle: (c, on) => { if (on === undefined ? !cls.has(c) : on) cls.add(c); else cls.delete(c); } },
    set innerHTML(_) {}, appendChild(c) { return c; }, addEventListener() {} };
}

function harness() {
  const ids = {};
  ['devices', 'devices-list', 'home-pair', 'home-pair-name', 'home-code', 'devices-empty'].forEach((id) => { ids[id] = element(id); });
  ids['home-pair'].classList.add('hidden');
  const document = { activeElement: null, getElementById: (id) => ids[id] || null, createElement: () => element() };
  ids['home-code'].focus = () => { ids['home-code'].focusCount++; document.activeElement = ids['home-code']; };
  const ctx = { receiverTargets: [], receiverPending: [], document, window: {}, soda: {}, toast() {} };
  vm.createContext(ctx);
  vm.runInContext(slice('let homePairFocusedFor = null;', '\nfunction fmtTime('), ctx);
  return { ctx, ids, document, render: () => vm.runInContext('renderHomeDevices()', ctx) };
}

test('the pairing request is the first thing in #devices, under a heading that names the TV', () => {
  const block = devicesBlock();
  const first = block.slice(block.indexOf('>') + 1).match(/<(\w+)[^>]*>/)[0];
  assert.match(first, /id="home-pair"/, 'first child of #devices: ' + first);
  const pair = block.slice(block.indexOf('id="home-pair"'), block.indexOf('id="home-pair-error"'));
  assert.match(pair, /<h2[^>]*><span id="home-pair-name">[^<]*<\/span> wants to pair<\/h2>/);
  assert.match(pair, /Type the 4-digit code shown on the TV/);

  const h = harness();
  h.ctx.receiverPending = [{ receiverId: 'tv-2', name: 'Bedroom TV' }];
  h.render();
  assert.equal(h.ids['home-pair'].classList.contains('hidden'), false);
  assert.equal(h.ids['home-pair-name'].textContent, 'Bedroom TV');
});

test('the code field takes focus when the request appears, once, not on every re-render', () => {
  const h = harness();
  h.render();
  assert.equal(h.ids['home-code'].focusCount, 0, 'no request, no focus');
  h.ctx.receiverPending = [{ receiverId: 'tv-2', name: 'Bedroom TV' }];
  h.render();
  assert.equal(h.document.activeElement, h.ids['home-code']);
  h.document.activeElement = null; // the person clicked elsewhere
  h.render(); h.render();
  assert.equal(h.ids['home-code'].focusCount, 1, 're-renders leave focus where the person put it');
  h.ctx.receiverPending = [];
  h.render();
  h.ctx.receiverPending = [{ receiverId: 'tv-2', name: 'Bedroom TV' }];
  h.render();
  assert.equal(h.ids['home-code'].focusCount, 2, 'a new request is a new prompt');
});

test('the empty state does not promise a field that is not there', () => {
  const empty = devicesBlock().match(/<div[^>]*id="devices-empty"[^>]*>([\s\S]*?)<a /)[1];
  assert.doesNotMatch(empty, /type its code here/);
  assert.match(empty, /Open Spritz Receiver on your LG TV/);
});
