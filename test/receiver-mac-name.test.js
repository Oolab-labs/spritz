'use strict';
// The TV names the Mac it is connected to (mockup next-ui `ready`/`reconnecting`, user decision 2026-12-15:
// the Computer Name, as in System Settings, not the hostname). The name often carries a person's name, so it is
// sent only after the TV has authenticated, in auth.ok, never in the unauthenticated discovery reply.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const proto = require('../src/main/receiver-protocol');
const { computerName } = require('../src/main/computer-name');

test('the Computer Name comes from scutil', async () => {
  const calls = [];
  const execFile = (file, args, opts, cb) => { calls.push([file, args]); cb(null, 'Kenny’s MacBook Pro\n', ''); };
  assert.equal(await computerName({ execFile, hostname: () => 'MacBook-Pro.local', platform: 'darwin' }), 'Kenny’s MacBook Pro');
  assert.deepEqual(calls[0], ['/usr/sbin/scutil', ['--get', 'ComputerName']]);
});

test('without a Computer Name it falls back to the hostname without .local', async () => {
  const execFile = (file, args, opts, cb) => cb(new Error('no'), '', '');
  assert.equal(await computerName({ execFile, hostname: () => 'MacBook-Pro.local', platform: 'darwin' }), 'MacBook-Pro');
  const empty = (file, args, opts, cb) => cb(null, '  \n', '');
  assert.equal(await computerName({ execFile: empty, hostname: () => 'iMac.local' }), 'iMac');
});

test('control characters are dropped and the name is kept to 64 characters', async () => {
  const execFile = (file, args, opts, cb) => cb(null, 'Den\u0007 ' + 'x'.repeat(100) + '\n', '');
  const n = await computerName({ execFile, hostname: () => 'h' });
  assert.equal(n.includes('\u0007'), false);
  assert.ok(n.length <= 64);
});

test('auth.ok can carry the Mac name; a bad one does not parse', () => {
  const ok = proto.authOk('sid', { receiverId: 'lg-1', displayName: 'LG', macName: 'Kenny’s MacBook Pro' });
  assert.equal(ok.macName, 'Kenny’s MacBook Pro');
  assert.ok(proto.parse(JSON.stringify(ok)).ok);
  const without = proto.authOk('sid', { receiverId: 'lg-1', displayName: 'LG' });
  assert.equal('macName' in without, false, 'no name, no field');
  const bad = (v) => proto.parse(JSON.stringify(Object.assign(proto.authOk('sid', { receiverId: 'lg-1' }), { macName: v }))).ok;
  assert.equal(bad('x'.repeat(65)), false);
  assert.equal(bad(42), false);
});

test('the discovery reply still carries only the hostname', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/main/receiver-service.js'), 'utf8');
  const beacon = src.slice(src.indexOf('spritz: true,'), src.indexOf('spritz: true,') + 120);
  assert.match(beacon, /os\.hostname\(\)/);
  assert.doesNotMatch(beacon, /macName|computerName/);
});

const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

test('the TV keeps the name from auth.ok and shows it while connected', () => {
  const auth = html.slice(html.indexOf("if (m.type === 'auth.ok')"), html.indexOf("if (m.type === 'auth.ok')") + 2500);
  assert.match(auth, /rememberMacName\(m\.macName\)/);
  const nodes = {};
  const el = (id) => nodes[id] || (nodes[id] = { textContent: '', className: '', style: {} });
  const store = {};
  const ctx = { note() {}, el, media: { id: null }, refusal: null, macLinked: false, window: {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } } };
  vm.createContext(ctx);
  const cut = (from, to) => { const a = html.indexOf(from); assert.ok(a >= 0, from); vm.runInContext(html.slice(a, html.indexOf(to, a)), ctx); };
  cut('var MAC_NAME_KEY', '/* end mac name */');
  cut('function setConn(on, text)', 'function onMessage(m)');
  ctx.setConn(true, null);
  assert.equal(nodes.conn.textContent, 'Connected', 'no name yet: as before');
  ctx.rememberMacName('Kenny’s MacBook Pro');
  ctx.setConn(false, 'Reconnecting…'); ctx.setConn(true, null);
  assert.equal(nodes.conn.textContent, 'Kenny’s MacBook Pro');
  assert.equal(ctx.macNameText(), 'Kenny’s MacBook Pro', 'kept across restarts in localStorage');
  ctx.rememberMacName(42);
  assert.equal(ctx.macNameText(), 'Kenny’s MacBook Pro', 'a non-string is ignored');
});

test('reconnecting names the Mac when it is known, else its address as before', () => {
  assert.match(html, /say\('Reconnecting to ' \+ \(macNameText\(\) \|\| remembered\) \+ '…'\)/);
});

test('the Mac service passes its name to the hub, and main gives it the Computer Name', () => {
  const svc = fs.readFileSync(path.join(__dirname, '../src/main/receiver-service.js'), 'utf8');
  assert.match(svc, /createReceiverHub\(\{[^}]*macName/);
  const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  assert.match(main, /computerName\(/);
});
