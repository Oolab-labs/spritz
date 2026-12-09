'use strict';
const withCastIcons = require('./helpers/cast-icon-stubs');
// rc.19 UX audit #4: "Forget" sat on the receiver row of the cast menu, right next to "ready", and on the home
// Devices list. One click revoked the TV's only pairing with no confirmation and no undo, and it was a <span>, so
// the keyboard could not reach it. Forgetting is not a way to choose where to play: it leaves the cast menu, and
// on the home list it is a real button that asks first.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function element(tag) {
  const cls = new Set(), listeners = {};
  const el = {
    tagName: String(tag || 'div').toUpperCase(), children: [], style: {}, dataset: {}, title: '', type: '', textContent: '',
    get className() { return [...cls].join(' '); }, set className(v) { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => cls.add(c)); },
    classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c),
      toggle: (c, on) => { if (on === undefined ? !cls.has(c) : on) cls.add(c); else cls.delete(c); } },
    set innerHTML(_) { el.children.length = 0; },
    appendChild(c) { el.children.push(c); return c; },
    addEventListener(type, cb) { (listeners[type] = listeners[type] || []).push(cb); },
    async fire(type) { for (const cb of listeners[type] || []) await cb({ stopPropagation() {}, preventDefault() {} }); },
  };
  return el;
}
const all = (el) => [el, ...el.children.flatMap(all)];

function harness({ confirmAnswer }) {
  const ids = {};
  ['receiver-section', 'receiver-list', 'receiver-pair', 'menu-cast', 'devices', 'devices-list', 'home-pair', 'devices-empty']
    .forEach((id) => { ids[id] = element('div'); });
  const forgot = [], asked = [];
  const ctx = {
    receiverTargets: [{ id: 'lg-1', name: 'webOS TV', status: 'online' }], receiverPending: [],
    document: { getElementById: (id) => ids[id] || null, createElement: element },
    window: {}, soda: { receiver: { forget: async (id) => { forgot.push(id); } } },
    confirm: (msg) => { asked.push(msg); return confirmAnswer; },
    refreshReceiverState: async () => {}, SpritzRouteHints: { routeDetail: () => '', routeTooltip: () => '' },
    fmtTime: String, closeMenus() {}, playOnReceiver() {}, receiverAdvanceId: null, toast() {},
  };
  ctx.window.confirm = ctx.confirm;
  vm.createContext(withCastIcons(ctx));
  vm.runInContext(slice('function renderReceivers() {', '\nfunction fmtTime('), ctx);
  return { ctx, ids, forgot, asked };
}

test('the cast menu row has no Forget: it is for choosing where to play', () => {
  const h = harness({ confirmAnswer: true });
  vm.runInContext('renderReceivers()', h.ctx);
  const nodes = all(h.ids['receiver-list']);
  assert.ok(nodes.length > 1, 'the receiver row rendered');
  assert.ok(!nodes.some((n) => n.classList.contains('receiver-forget')), 'no .receiver-forget in the cast menu');
  assert.ok(!nodes.some((n) => n.textContent === 'Forget'), 'no Forget text in the cast menu');
});

test('home Devices: Forget is a keyboard-reachable button, and Cancel on the confirm forgets nothing', async () => {
  const h = harness({ confirmAnswer: false });
  vm.runInContext('renderHomeDevices()', h.ctx);
  const forget = all(h.ids['devices-list']).find((n) => n.classList.contains('receiver-forget'));
  assert.ok(forget, 'the home list still offers Forget');
  assert.equal(forget.tagName, 'BUTTON');
  assert.equal(forget.type, 'button');
  await forget.fire('click');
  assert.deepEqual(h.asked, ['Forget webOS TV? It will need a new pairing code.']);
  assert.deepEqual(h.forgot, [], 'declined: the pairing is kept');
});

test('home Devices: confirming Forget revokes that TV', async () => {
  const h = harness({ confirmAnswer: true });
  vm.runInContext('renderHomeDevices()', h.ctx);
  const forget = all(h.ids['devices-list']).find((n) => n.classList.contains('receiver-forget'));
  await forget.fire('click');
  assert.equal(h.asked.length, 1);
  assert.deepEqual(h.forgot, ['lg-1']);
});
