'use strict';
// Two Macs in the house run Spritz. A TV looking for its own while that one slept, or was out of reach for a few
// seconds, remembered whichever Mac answered. That one does not know the TV, and the TV never went back to its own.
// The whole TV page runs here against real Macs (their own hub and list of TVs) on a home network the test controls.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { EventEmitter } = require('events');
const { tv, film } = require('./helpers/tv-page');
const createHub = require('../src/main/receiver-hub');
const R = require('../src/main/receiver-registry');
const wsf = require('../src/main/ws-frame');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

const address = (n) => [10, 0, 0, n].join('.');
const OWN = 'Living Room Mac', OTHER = 'Office Mac', THIRD = 'Kitchen Mac';

// The TV page with its real send(), discovery requests and sockets. A Mac that is not `up` answers nothing.
function house(t0) {
  const t = tv(), macs = [], later = (f, ms) => t.w.setTimeout(f, ms || 1);
  t0.after(() => macs.forEach((m) => m.hub.teardown()));
  const at = (ip) => macs.find((m) => m.up && m.ip === ip);
  t.w.XMLHttpRequest = function () {
    let ip = '';
    this.open = (_, url) => { ip = new URL(url, 'http://tv').hostname; };
    this.send = () => {
      const m = at(ip);
      if (!m) { later(() => this.ontimeout(), this.timeout); return; }
      later(() => Object.assign(this, { readyState: 4, status: 200, responseText: JSON.stringify({ spritz: true, name: m.name.replace(/ /g, '-'), protocol: 1, port: 8090 }) }).onreadystatechange(), 5);
    };
  };
  t.w.WebSocket = function (url) {
    const m = at(new URL(url).hostname), end = new EventEmitter(); // `end`: the Mac's side of this connection
    const lost = () => later(() => { if (this.readyState !== 3) { this.readyState = 3; this.onclose({}); } });
    this.readyState = 0;
    this.send = (text) => later(() => end.emit('data', wsf.encodeText(text)));
    this.close = () => { this.readyState = 2; later(() => { end.emit('data', wsf.encode(wsf.OP.CLOSE, '')); lost(); }); };
    if (!m) { lost(); return; }
    Object.assign(end, { setNoDelay() {}, destroy: lost, write: (b) => {
      later(() => {
        if (this.readyState > 1) return;
        if (typeof b === 'string') { this.readyState = 1; this.onopen({}); return; }
        wsf.decode(b).frames.filter((f) => f.type === 'text').forEach((f) => this.onmessage({ data: f.text }));
      });
      return true;
    } });
    later(() => m.hub.handleUpgrade({ url: '/receiver', headers: { upgrade: 'websocket', 'sec-websocket-key': 'k' } }, end, null));
  };
  const a = html.indexOf('function send(type, fields)');
  t.w.ownIp = address(50);
  t.run(html.slice(a, html.indexOf('\n}\n', a) + 2) + 'ownAddress = function (done) { setTimeout(function () { done(ownIp); }, 1); }; authed = false; macLinked = false;');
  const mac = (name, n, up = true) => {
    const m = { name, ip: address(n), up, hub: createHub({ registry: R.emptyRegistry(), macName: () => name }) };
    m.sleep = () => { m.up = false; m.hub.sessions().forEach((s) => m.hub.drop(s, 'asleep')); };
    m.wake = (newN) => { m.up = true; if (newN) m.ip = address(newN); };
    m.has = () => m.hub.sessions().some((s) => m.hub.isAuthenticated(s)); // this Mac and the TV have accepted each other
    macs.push(m); return m;
  };
  const text = (id) => t.el(id).textContent;
  return { t, mac, text, tick: t.tick, remembered: () => t.w.localStorage.getItem('spritz.host'), offersPairing: () => !t.el('statusactions').hidden,
    code: () => (t.el('pairbox').style.display !== 'none' ? text('code') : null) };
}

// A TV paired with its own Mac and connected to it. The other Mac is off. `own`, `other`: the last part of their addresses.
function paired(t0, { own = 20, other = 10 } = {}) {
  const h = house(t0), mine = h.mac(OWN, own), stranger = h.mac(OTHER, other, false);
  h.tick(5000); assert.equal(mine.hub.confirmPairing(h.code()).ok, true);
  h.tick(1000); mine.sleep(); mine.wake(); h.tick(5000); // connected once more: the TV has its name by now
  assert.ok(mine.has()); assert.equal(h.text('conn'), 'Connected to ' + OWN); assert.equal(h.remembered(), mine.ip);
  return { h, mine, stranger };
}
// The same TV later: its own Mac asleep, the other one on and saying it does not know this TV.
function refused(t0, where) {
  const s = paired(t0, where);
  s.mine.sleep(); s.stranger.wake(); s.h.tick(40000);
  assert.equal(s.stranger.has(), false); assert.ok(s.h.offersPairing());
  return s;
}

test('its own Mac sleeps and another one answers: the TV goes back to its own when it wakes', (t0) => {
  const { h, mine } = refused(t0);
  assert.equal(h.remembered(), mine.ip, 'the other Mac took the place of the one this TV is paired with');
  mine.wake(); h.tick(10000);
  assert.ok(mine.has(), 'its own Mac is on and the TV is not connected to it');
  assert.equal(h.text('hint'), 'Ready to play'); assert.equal(h.text('conn'), 'Connected to ' + OWN);
  assert.equal(h.offersPairing(), false);
});

test('it goes back within seconds whenever its Mac wakes, also after a long wait', (t0) => {
  for (const waited of [0, 4, 8, 12, 16, 20, 24, 28, 600].map((s) => s * 1000)) {
    const { h, mine } = refused(t0);
    h.tick(waited); assert.ok(h.offersPairing(), 'the other Mac keeps its words and buttons on the screen');
    mine.wake(); h.tick(7000);
    assert.ok(mine.has(), `not back 7 s after its Mac woke (${waited / 1000} s into the wait)`);
  }
});

test('its Mac is out of reach for a few seconds during a film: the TV goes back to it, and the film plays on', (t0) => {
  const { h, mine, stranger } = paired(t0);
  film(h.t); stranger.wake(); mine.sleep(); h.tick(8000);
  assert.equal(h.t.el('rmover').hidden, false, 'the other Mac has answered by now');
  mine.wake(); h.tick(10000);
  assert.ok(mine.has(), 'a few seconds away and the TV was lost to its Mac');
  assert.equal(mine.hub.receiverFor(mine.hub.sessions()[0]).playing.mediaId, 'm1', 'and it says which film it is on');
  assert.deepEqual([h.t.run('media.id'), h.t.v.paused, h.t.el('rmover').hidden], ['m1', false, true]);
});

test('its Mac wakes with a new address while the other one is the first to answer', (t0) => {
  const { h, mine } = refused(t0, { own: 20, other: 10 });
  mine.wake(77); h.tick(60000);
  assert.ok(mine.has(), 'the search stopped at the Mac that had already refused');
  assert.equal(h.remembered(), mine.ip);
});

test('two other Macs, neither knows this TV: it asks each once, and still goes back to its own', (t0) => {
  const { h, mine, stranger } = paired(t0), third = h.mac(THIRD, 90);
  const asked = []; for (const m of [stranger, third]) m.hub.on('auth.failed', () => asked.push(m.name));
  mine.sleep(); stranger.wake(); h.tick(5 * 60 * 1000);
  assert.deepEqual(asked, [OTHER, THIRD]);
  mine.wake(); h.tick(10000);
  assert.ok(mine.has());
});

test('the screen names the Mac that refused, not the one that is asleep', (t0) => {
  const { h, mine, stranger } = refused(t0);
  assert.equal(h.text('hint'), 'Office-Mac doesn’t know this TV');
  for (let s = 0; s < 60; s++) { h.tick(1000); assert.equal(h.text('conn'), 'Office-Mac · not paired', 'the search goes on behind a still screen'); }
  mine.wake(); h.tick(10000); film(h.t); mine.sleep(); h.tick(8000);
  assert.equal(h.text('rm-h1'), 'Office-Mac doesn’t know this TV', 'over a film too');
  assert.equal(stranger.has(), false);
  h.t.run('stop()'); h.tick(1000);
  assert.equal(h.text('hint'), 'Office-Mac doesn’t know this TV', 'and on the home screen once the film has ended');
});

test('the other Mac goes to sleep as well: the screen says the TV is looking, and its own gets it back', (t0) => {
  const { h, mine, stranger } = refused(t0);
  stranger.sleep(); h.tick(6000);
  assert.match(h.text('conn'), /^Looking for Spritz on /);
  h.tick(60000); assert.equal(h.t.el('findbox').hidden, false);
  mine.wake(); h.tick(10000);
  assert.ok(mine.has()); assert.equal(h.text('conn'), 'Connected to ' + OWN);
});

test('a Mac that says yes without proof is not remembered either', (t0) => {
  const { h, mine, stranger } = paired(t0);
  stranger.hub.handleUpgrade = (req, end) => { // an impostor: it greets, and says yes to any TV
    const say = (type, more) => end.write(wsf.encodeText(JSON.stringify({ v: 1, type, sid: 'x', t: 0, ...more })));
    end.write('HTTP/1.1 101'); say('hello', { nonce: 'n' });
    end.on('data', (b) => { if (/"auth"/.test(wsf.decode(b).frames.map((f) => f.text).join())) say('auth.ok', { proof: 'f'.repeat(64) }); });
  };
  mine.sleep(); stranger.wake(); h.tick(40000);
  assert.match(h.text('hint'), /could not prove/); assert.equal(h.remembered(), mine.ip);
  mine.wake(); h.tick(30000); assert.ok(mine.has());
});

test('never paired: it takes whichever Mac it finds and shows its code', (t0) => {
  const h = house(t0), a = h.mac(OWN, 20), b = h.mac(OTHER, 10);
  h.tick(5000);
  assert.equal(h.remembered(), b.ip);
  assert.equal(a.hub.pending().length + b.hub.pending().length, 1);
  assert.equal(b.hub.confirmPairing(h.code()).ok, true); h.tick(1000);
  assert.ok(b.has());
});

test('the same Mac with a new address is found and remembered', (t0) => {
  const { h, mine } = paired(t0);
  mine.sleep(); mine.wake(77); h.tick(20000);
  assert.ok(mine.has()); assert.equal(h.remembered(), mine.ip);
  assert.equal(h.text('conn'), 'Connected to ' + OWN);
});

test('a new Mac in place of the old one: Pair again pairs with the Mac on the screen, and the TV stays with it', (t0) => {
  const { h, mine, stranger } = refused(t0);
  h.t.el('pair-again').click(); h.tick(5000);
  assert.equal(stranger.hub.confirmPairing(h.code()).ok, true); h.tick(1000);
  assert.ok(stranger.has()); assert.equal(h.remembered(), stranger.ip);
  assert.notEqual(h.text('conn'), 'Connected to ' + OWN);
  mine.wake(); h.tick(60000); assert.ok(stranger.has() && !mine.has(), 'chosen on purpose: the old one does not take it back');
});

test('the old Mac wakes in the moment Pair again is pressed: the code is still the other one’s', (t0) => {
  for (let s = 0; s < 30; s += 2) { // whatever the search is doing just then
    const { h, mine, stranger } = refused(t0);
    h.tick(s * 1000); h.t.el('pair-again').click(); mine.wake(); h.tick(5000);
    assert.deepEqual([stranger.hub.pending().length, mine.hub.pending().length], [1, 0], `pressed ${s} s into the wait`);
  }
});

test('Pair again asks the other Mac at once, however long its words have been up', (t0) => {
  const { h, stranger } = refused(t0);
  h.tick(10 * 60 * 1000); h.t.el('pair-again').click(); h.tick(5000);
  assert.equal(stranger.hub.pending().length, 1);
});

test('Change Mac, and Search again, still find the Mac that refused', (t0) => {
  const { h, stranger } = refused(t0);
  let asked = 0; stranger.hub.on('auth.failed', () => { asked++; });
  h.t.el('change-mac').click(); h.tick(5000);
  assert.equal(asked, 1); assert.ok(h.offersPairing());
  stranger.sleep(); h.tick(60000); assert.equal(h.t.el('findbox').hidden, false);
  stranger.wake(); h.t.el('find-again').click(); h.tick(5000);
  assert.equal(asked, 2); assert.ok(h.offersPairing());
});

test('after Change Mac its own Mac still gets it back', (t0) => {
  const { h, mine } = refused(t0);
  h.t.el('change-mac').click(); h.tick(20000);
  mine.wake(); h.tick(60000);
  assert.ok(mine.has()); assert.equal(h.remembered(), mine.ip);
});

test('an address typed by hand is a choice: remembered at once, and kept when the other Mac wakes', (t0) => {
  const { h, mine, stranger } = paired(t0);
  mine.sleep(); h.tick(40000); h.t.el('type-addr').click();
  stranger.wake(); h.t.el('addr').value = stranger.ip; h.t.el('addr-go').click(); h.tick(10);
  assert.equal(h.remembered(), stranger.ip);
  h.tick(5000); assert.equal(h.text('hint'), 'Office-Mac doesn’t know this TV');
  mine.wake(); h.tick(120000);
  assert.equal(h.remembered(), stranger.ip); assert.ok(h.offersPairing());
  h.t.el('pair-again').click(); h.tick(5000); assert.equal(stranger.hub.pending().length, 1);
});

test('removed by its own Mac: the screen stays with that one, though another is on', (t0) => {
  const { h, mine, stranger } = paired(t0);
  const asked = []; for (const m of [mine, stranger]) m.hub.on('connected', () => asked.push(m.name));
  stranger.wake(); mine.hub.revoke(mine.hub.receiverFor(mine.hub.sessions()[0]).receiverId); h.tick(120000);
  assert.deepEqual(asked, [], 'no new line to either'); assert.equal(h.text('hint'), OWN + ' removed this TV');
  h.t.el('pair-again').click(); h.tick(5000);
  assert.deepEqual([mine.hub.pending().length, stranger.hub.pending().length], [1, 0]);
  assert.equal(mine.hub.confirmPairing(h.code()).ok, true); h.tick(5000);
  assert.equal(h.text('conn'), 'Connected to ' + OWN);
});
