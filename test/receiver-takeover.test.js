'use strict';

// A paired television is not taken over by a device on the Wi-Fi, with nobody touching the remote.
//
// Found by the 2026-12 audit of rc.21, after the rc.18 fix that made the Mac prove itself:
//   1. A greeting with no nonce made a paired TV ask for a pairing code by itself; the answer (pair.accepted)
//      then replaced its credential.
//   2. An unasked pairing code with no time left did the same, through the countdown that renews a dead code.
//   3. A line the TV had given up but never closed was still listened to, and `authed` is the TV's, not a line's:
//      once the real Mac had signed in, a command on the old line was obeyed.
// The whole page runs here, as written (test/helpers/tv-page.js).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tv } = require('./helpers/tv-page');
const T = require('../webos-receiver/receiver-trust.js');

const TOKEN = 'spritz.receiverToken';
function pairedTv() {
  const t = tv();
  t.run('authed = false; pairRequested = false; localStorage.setItem("' + TOKEN + '", "REAL-TOKEN")');
  t.sent.length = 0;
  return t;
}
function newTv() {
  const t = tv();
  t.run('authed = false; pairRequested = false; localStorage.removeItem("' + TOKEN + '")');
  t.sent.length = 0;
  return t;
}
const said = (t) => t.sent.map((s) => s[0]);
const token = (t) => t.run('readToken()');
const LOAD = { type: 'load', mediaId: 'x', url: 'http://203.0.113.9/x.mp4', title: 'not from your Mac', startSec: 0 };

test('a greeting without a nonce does not make a paired TV ask to pair, and the credential it is then sent is not taken', () => {
  const t = pairedTv();
  t.msg({ type: 'hello', sid: 's' });
  assert.ok(!said(t).includes('pair.request'), 'the TV asked nobody: ' + said(t));
  t.msg({ type: 'pair.accepted', token: 'EVIL' });
  assert.equal(token(t), 'REAL-TOKEN');
  assert.equal(t.run('authed'), false);
  t.msg(LOAD);
  assert.notEqual(t.v.src, LOAD.url);
});

test('an unasked pairing code that has run out does not make a paired TV ask for another', () => {
  const t = pairedTv();
  t.msg({ type: 'hello', sid: 's', nonce: 'n1' });
  assert.deepEqual(said(t), ['hello', 'auth']);
  t.msg({ type: 'pair.challenge', code: '0000', expiresAt: 1, t: 0 });
  t.tick(5000);
  assert.ok(!said(t).includes('pair.request'), 'the TV asked nobody: ' + said(t));
  t.msg({ type: 'pair.accepted', token: 'EVIL' });
  assert.equal(token(t), 'REAL-TOKEN');
  assert.equal(t.run('authed'), false);
});

test('a paired TV does not ask for a code whatever calls for one', () => {
  const t = pairedTv();
  t.run('requestPairingCode()');
  assert.deepEqual(said(t), []);
  assert.equal(t.run('pairRequested'), false);
});

test('a TV with no credential still pairs: it asks, shows the code, and takes the credential', () => {
  const t = newTv();
  t.msg({ type: 'hello', sid: 's', nonce: 'n1' });
  assert.ok(said(t).includes('pair.request'));
  t.msg({ type: 'pair.challenge', code: '4821', expiresAt: 120000, t: 0 });
  assert.equal(t.el('code').textContent, '4821');
  t.msg({ type: 'pair.accepted', token: 'NEW-TOKEN', macName: 'Mac' });
  assert.equal(token(t), 'NEW-TOKEN');
  assert.equal(t.run('authed'), true);
});

test('a TV with no credential takes none it did not ask for, and none that is not text', () => {
  const t = newTv();
  t.msg({ type: 'pair.accepted', token: 'EVIL' });
  assert.equal(token(t), null);
  t.msg({ type: 'hello', sid: 's', nonce: 'n1' });
  t.msg({ type: 'pair.accepted', token: { toString: 1 } });
  assert.equal(token(t), null);
  assert.equal(t.run('authed'), false);
});

test('Pair again is still the way to a new credential: the old one is forgotten first, then the TV asks', () => {
  const t = pairedTv();
  t.msg({ type: 'hello', sid: 's', nonce: 'n1' });
  t.run('pairAgain()');
  assert.equal(token(t), null);
  t.sent.length = 0;
  t.msg({ type: 'hello', sid: 's2', nonce: 'n2' }); // the new line's greeting
  assert.ok(said(t).includes('pair.request'));
  t.msg({ type: 'pair.accepted', token: 'SECOND-TOKEN' });
  assert.equal(token(t), 'SECOND-TOKEN');
});

test('the rule itself: pairing messages only in answer to this TV\'s own request, and never to a TV that holds a credential', () => {
  for (const type of ['pair.challenge', 'pair.declined', 'pair.accepted']) {
    assert.equal(T.accepts(type, {}), false, type + ' unasked');
    assert.equal(T.accepts(type, { pairRequested: true }), true, type + ' asked for');
    assert.equal(T.accepts(type, { pairRequested: true, paired: true }), false, type + ' to a paired TV');
    assert.equal(T.accepts(type, { authed: true }), false, type + ' from a proven Mac, unasked');
  }
  for (const type of ['hello', 'auth.ok', 'auth.failed']) assert.equal(T.accepts(type, {}), true, type);
});

// ---- lines ----

// The page's own connect(), with the search answered by the test and sockets the test can speak on.
function withLines(t) {
  const lines = [];
  function WS(url) { this.url = url; this.readyState = 1; this.closed = false; lines.push(this); }
  WS.prototype.send = function () {};
  WS.prototype.close = function () { this.closed = true; this.readyState = 3; };
  t.w.WebSocket = WS;
  t.run('versionReady = true; host = function (done) { done(__host); }');
  const v = t.run('PROTOCOL_VERSION');
  return {
    lines,
    connect(h) { t.w.__host = h; t.run('connect()'); return lines[lines.length - 1]; },
    say(line, m) { line.onmessage({ data: JSON.stringify({ v, ...m }) }); }
  };
}

test('a line given up for a Mac that says it is newer is closed, and nothing said on it is obeyed', () => {
  const t = pairedTv();
  const net = withLines(t);
  const old = net.connect('10.0.0.10'); old.onopen();
  net.say(old, { type: 'hello', sid: 'a', nonce: 'n1' });
  // The search now finds an address whose reply claims a newer protocol: the TV says so and keeps looking.
  t.run('beacons["10.0.0.11"] = { protocol: PROTOCOL_VERSION + 1, full: false, name: "x" }');
  const count = net.lines.length;
  net.connect('10.0.0.11');
  assert.equal(net.lines.length, count, 'no line is opened to a newer Mac');
  assert.equal(old.closed, true, 'the line given up is closed');
  // Its own Mac signs in on a new line. (Stood in for: the proof itself is receiver-mutual-auth.test.js.)
  const mine = net.connect('10.0.0.5'); mine.onopen();
  t.run('authed = true');
  // Even a line that would not close is not listened to.
  net.say(old, LOAD);
  assert.notEqual(t.v.src, LOAD.url);
  assert.notEqual(t.run('media.id'), 'x');
  // The line in use is.
  net.say(mine, { ...LOAD, mediaId: 'mine', url: 'http://10.0.0.5/film.mp4' });
  assert.equal(t.run('media.id'), 'mine');
});

test('a line given up for a Mac that is full is closed too', () => {
  const t = pairedTv();
  const net = withLines(t);
  const old = net.connect('10.0.0.10'); old.onopen();
  t.run('beacons["10.0.0.12"] = { protocol: PROTOCOL_VERSION, full: true, name: "x" }');
  net.connect('10.0.0.12');
  assert.equal(old.closed, true);
});

test('a greeting without a nonce to a paired TV ends that line', () => {
  const t = pairedTv();
  const net = withLines(t);
  const line = net.connect('10.0.0.10'); line.onopen();
  net.say(line, { type: 'hello', sid: 'a' });
  assert.equal(line.closed, true);
});
