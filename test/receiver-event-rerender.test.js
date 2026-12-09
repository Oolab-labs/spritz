'use strict';
const withCastIcons = require('./helpers/cast-icon-stubs');
// While a film plays on a Spritz Receiver the TV reports its position every second and its state on every
// waiting/stalled flag, and each 'targets' event rebuilt the cast-menu receiver rows, the home Devices list
// (with a macAddress IPC that runs os.networkInterfaces() in main) and the whole cast menu. Rows replaced
// about once a second drop a click whose mousedown and mouseup straddle a rebuild, and lose keyboard focus.
// Only what the viewer can see changing should be touched.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function element(tag) {
  const cls = new Set();
  const el = {
    tagName: String(tag || 'div').toUpperCase(), children: [], style: {}, dataset: {}, title: '', type: '', textContent: '',
    get className() { return [...cls].join(' '); }, set className(v) { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => cls.add(c)); },
    classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c),
      toggle: (c, on) => { if (on === undefined ? !cls.has(c) : on) cls.add(c); else cls.delete(c); } },
    set innerHTML(_) { el.children.length = 0; },
    appendChild(c) { el.children.push(c); return c; },
    addEventListener() {},
  };
  return el;
}
const all = (el) => [el, ...el.children.flatMap(all)];
const statusText = (list) => all(list).filter((n) => n.classList.contains('receiver-status')).map((n) => n.textContent);

function harness() {
  const ids = {};
  ['receiver-section', 'receiver-list', 'receiver-pair', 'menu-cast', 'devices', 'devices-list', 'home-pair', 'devices-empty', 'devices-address']
    .forEach((id) => { ids[id] = element('div'); });
  const calls = { mac: 0, castMenu: 0 };
  let deliver;
  const ctx = {
    receiverTargets: [], receiverPending: [], receiverTargetRevision: 0, receiverPairingRevision: 0,
    document: { getElementById: (id) => ids[id] || null, createElement: element },
    soda: { receiver: { macAddress: async () => { calls.mac++; return '192.168.1.5'; }, onEvent: (cb) => { deliver = cb; } } },
    refreshReceiverState: async () => {}, SpritzRouteHints: { routeDetail: () => '', routeTooltip: () => '' },
    fmtTime: (s) => '0:' + String(s).padStart(2, '0'), closeMenus() {}, playOnReceiver() {}, receiverAdvanceId: null, toast() {},
    renderCastMenu() { calls.castMenu++; }, refreshCast() {}, wirePairForm() {},
  };
  ctx.window = ctx;
  vm.createContext(withCastIcons(ctx));
  vm.runInContext(slice('function renderReceivers() {', '\nfunction fmtTime(') + slice('async function initReceivers()', '\n// One pairing form'), ctx);
  ctx.soda.receiver.list = async () => []; ctx.soda.receiver.pending = async () => [];
  return { ctx, ids, calls, init: () => vm.runInContext('initReceivers()', ctx), send: (ev) => deliver(ev) };
}
const tv = (state, t) => ({ id: 'lg-1', name: 'webOS TV', status: 'online', version: '0.6.0', playback: { state, currentTime: t, mediaId: 'm', epoch: 'e' } });

test('a position report updates the receiver row in place instead of rebuilding it', async () => {
  const h = harness();
  await h.init();
  h.send({ type: 'targets', targets: [tv('playing', 1)] });
  const row = h.ids['receiver-list'].children[0];
  assert.ok(row, 'the receiver row rendered');
  h.send({ type: 'position', position: { receiverId: 'lg-1', currentTime: 2, mediaId: 'm', epoch: 'e' } });
  assert.equal(h.ids['receiver-list'].children[0], row, 'the same row survives the position report');
  assert.deepEqual(statusText(h.ids['receiver-list']), ['playing · 0:02'], 'and its status shows the new time');
  h.send({ type: 'targets', targets: [tv('paused', 2)] });
  assert.equal(h.ids['receiver-list'].children[0], row, 'a state change on the same TV keeps the row too');
  assert.deepEqual(statusText(h.ids['receiver-list']), ['paused · 0:02']);
  h.send({ type: 'targets', targets: [{ ...tv('paused', 2), status: 'offline' }] });
  assert.notEqual(h.ids['receiver-list'].children[0], row, 'going offline changes the row, so it is rebuilt');
  assert.deepEqual(statusText(h.ids['receiver-list']), ['offline']);
});

test('playback-only targets events leave the home Devices list alone and do not re-ask main for the address', async () => {
  const h = harness();
  await h.init();
  h.send({ type: 'targets', targets: [tv('playing', 1)] });
  const row = h.ids['devices-list'].children[0];
  assert.ok(row, 'the device row rendered');
  const macBefore = h.calls.mac;
  for (let i = 2; i < 12; i++) h.send({ type: 'targets', targets: [tv(i % 2 ? 'waiting' : 'playing', i)] });
  assert.equal(h.ids['devices-list'].children[0], row, 'the row (and its Forget button) survives');
  assert.equal(h.calls.mac, macBefore, 'no macAddress IPC per receiver event');
  h.send({ type: 'targets', targets: [{ ...tv('playing', 12), status: 'offline' }] });
  assert.notEqual(h.ids['devices-list'].children[0], row, 'a visible change still re-renders');
});

test('the cast menu is rebuilt only when receivers appear or disappear', async () => {
  const h = harness();
  await h.init();
  h.send({ type: 'targets', targets: [tv('playing', 1)] });
  const after = h.calls.castMenu;
  assert.ok(after >= 1, 'the first receiver changes the empty-menu row');
  for (let i = 2; i < 8; i++) h.send({ type: 'targets', targets: [tv('playing', i)] });
  assert.equal(h.calls.castMenu, after, 'state reports from the same TV do not rebuild the cast menu');
  h.send({ type: 'targets', targets: [] });
  assert.equal(h.calls.castMenu, after + 1, 'losing the last receiver does');
});
