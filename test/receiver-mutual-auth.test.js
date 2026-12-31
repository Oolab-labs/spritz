'use strict';

// The television must not obey a Mac that cannot prove it is the one it paired with.
//
// Found by the 2026-12 security review: the receiver acted on load/play/seek from any socket it had
// connected to, accepted an unsolicited `pair.accepted` (overwriting its credential), and treated any
// `auth.failed` as a reason to wipe its credential and pair again — so a fake "Spritz" on the Wi-Fi
// could take the TV over without anyone touching the remote.
//
// The fix is mutual: the TV sends a challenge of its own with `auth`, and the Mac's `auth.ok` must
// carry HMAC(token, "spritz-controller:" + challenge + ":" + nonce). Only the holder of the shared
// credential can produce it, and the domain prefix means the TV's own proof can never be reflected
// back as the Mac's.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const R = require('../src/main/receiver-registry');
const proto = require('../src/main/receiver-protocol');
const H = require('../webos-receiver/hmac.js');
const T = require('../webos-receiver/receiver-trust.js');

const pairedRegistry = () => {
  const reg = R.emptyRegistry();
  const b = R.beginPairing(reg, { sessionId: 's', receiverId: 'lg-1', name: 'LG' });
  return { reg, token: R.confirmPairing(reg, { code: b.code }).token };
};
const hex = (n) => crypto.randomBytes(n).toString('hex');

// ---- the Mac's half ---------------------------------------------------------------------------

test('authenticate answers a television challenge with a controller proof', () => {
  const { reg, token } = pairedRegistry();
  const nonce = R.newNonce(), challenge = hex(16);
  const a = R.authenticate(reg, { receiverId: 'lg-1', nonce, proof: R.proofFor(token, nonce), challenge });
  assert.equal(a.ok, true);
  assert.equal(a.controllerProof, R.controllerProof(token, challenge, nonce));
  assert.notEqual(a.controllerProof, R.proofFor(token, nonce), 'the Mac proof must differ from the TV proof');
  assert.equal(JSON.stringify(a).includes(token), false, 'authenticate must never hand back the credential');
});

test('no challenge, no controller proof; a failed authentication never yields one', () => {
  const { reg, token } = pairedRegistry();
  const nonce = R.newNonce();
  assert.equal(R.authenticate(reg, { receiverId: 'lg-1', nonce, proof: R.proofFor(token, nonce) }).controllerProof, undefined);
  const bad = R.authenticate(reg, { receiverId: 'lg-1', nonce, proof: R.proofFor('wrong', nonce), challenge: hex(16) });
  assert.equal(bad.ok, false);
  assert.equal(bad.controllerProof, undefined);
});

test('the protocol carries the challenge in auth and the proof in auth.ok, and validates both', () => {
  const challenge = hex(16), proof = hex(32);
  const a = proto.parse(proto.serialize(proto.auth('s', { receiverId: 'lg-1', proof: hex(32), challenge })));
  assert.equal(a.ok, true); assert.equal(a.msg.challenge, challenge);
  const ok = proto.parse(proto.serialize(proto.authOk('s', { receiverId: 'lg-1', proof })));
  assert.equal(ok.ok, true); assert.equal(ok.msg.proof, proof);
  assert.equal(proto.parse(JSON.stringify(proto.envelope('auth', 's', { receiverId: 'x', proof: 'p', challenge: 7 }))).ok, false);
  assert.equal(proto.parse(JSON.stringify(proto.envelope('auth', 's', { receiverId: 'x', proof: 'p', challenge: 'short' }))).ok, false);
  assert.equal(proto.parse(JSON.stringify(proto.envelope('auth.ok', 's', { receiverId: 'x', proof: { a: 1 } }))).ok, false);
  // An old receiver sends no challenge; it must still parse.
  assert.equal(proto.parse(proto.serialize(proto.auth('s', { receiverId: 'lg-1', proof: hex(32) }))).ok, true);
});

// ---- the TV's half ------------------------------------------------------------------------------

test("the TV's HMAC (hmac.js) verifies the Mac's proof (node crypto) — the two implementations agree", () => {
  const token = R.newToken(), nonce = R.newNonce(), challenge = T.newChallenge();
  assert.equal(T.controllerProof(H.hmacSha256Hex, token, challenge, nonce), R.controllerProof(token, challenge, nonce));
  assert.equal(T.verifyController(H.hmacSha256Hex, token, challenge, nonce, R.controllerProof(token, challenge, nonce)), true);
});

test('the TV rejects a missing, wrong, reflected or replayed controller proof', () => {
  const token = R.newToken(), nonce = R.newNonce(), challenge = T.newChallenge();
  const v = (proof, t, c, n) => T.verifyController(H.hmacSha256Hex, t === undefined ? token : t, c || challenge, n || nonce, proof);
  assert.equal(v(undefined), false);
  assert.equal(v(''), false);
  assert.equal(v(R.controllerProof('another-token', challenge, nonce)), false);
  assert.equal(v(R.proofFor(token, nonce)), false, "the TV's own proof reflected back must not pass");
  assert.equal(v(R.controllerProof(token, T.newChallenge(), nonce)), false, 'a proof for an older challenge must not pass');
  assert.equal(v(R.controllerProof(token, challenge, nonce), null), false, 'no stored credential, nothing to verify against');
});

test('challenges are 128-bit hex and do not repeat', () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const c = T.newChallenge();
    assert.match(c, /^[0-9a-f]{32}$/);
    assert.equal(seen.has(c), false); seen.add(c);
  }
});

test('before the Mac has proved itself the TV acts only on the handshake', () => {
  const pre = { authed: false, pairRequested: false };
  for (const type of ['load', 'play', 'pause', 'seek', 'stop', 'subtitles', 'select-track', 'pair.accepted']) {
    assert.equal(T.accepts(type, pre), false, type + ' accepted before authentication');
  }
  for (const type of ['hello', 'auth.ok', 'auth.failed']) {
    assert.equal(T.accepts(type, pre), true, type + ' refused before authentication');
  }
  // A code, its refusal and the credential: only in answer to this TV's own request (receiver-takeover.test.js).
  for (const type of ['pair.challenge', 'pair.declined']) assert.equal(T.accepts(type, pre), false, type + ' taken unasked');
  for (const type of ['pair.challenge', 'pair.declined', 'pair.accepted']) assert.equal(T.accepts(type, { authed: false, pairRequested: true }), true, type);
  for (const type of ['load', 'play', 'pause', 'seek', 'stop', 'subtitles', 'select-track']) {
    assert.equal(T.accepts(type, { authed: true, pairRequested: false }), true);
  }
  assert.equal(T.accepts('something-new', { authed: true, pairRequested: false }), false, 'unknown types are not commands');
});

// ---- the page: onMessage as the TV actually runs it ----------------------------------------------

const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
function page({ token } = {}) {
  const store = { token: token || null };
  const calls = [];
  const rec = (name) => (...a) => { calls.push([name, ...a]); };
  const ctx = {
    macBeat: 0, // the page's own: when the Mac was last heard (test/tv-notices-mac-gone.test.js)
    window: { SpritzHmac: H }, SpritzReceiverTrust: T, SpritzHomeFlow: require('../webos-receiver/home-flow'), SpritzRefusal: require('../webos-receiver/refusal'), refusalView: null,
    sid: null, NONCE: null, CHALLENGE: null, authed: false, pairRequested: false, lastCodeRequestAt: 0,
    refusal: null, backoff: 1000, RECONNECT_MIN: 1000,
    media: { id: null }, video: { currentTime: 0, paused: true, ended: false }, lastState: 'idle',
    RECEIVER_ID: 'lg-1', NAME: 'webOS TV', RECEIVER_VERSION: '0.6.0', filmTime: (n) => n,
    ws: { close: rec('ws.close') },
    send: (type, fields) => { calls.push(['send', type, fields]); return true; },
    readToken: () => store.token, writeToken: (t) => { store.token = t; }, clearToken: () => { store.token = null; },
    showPairing: rec('showPairing'), hidePairing: rec('hidePairing'), showRemovedOver: rec('showRemovedOver'), refreshIdleActions() {}, rememberMacName() {}, macNameText: () => null, macHereName: () => null,
    macHost: 'own', rememberedHost: () => 'own', rememberHost() {}, // this TV's own Mac; two Macs: tv-keeps-its-mac.test.js
    setConn: rec('setConn'), announce: rec('announce'), startPairCountdown() {}, el: () => ({}),
    load: rec('load'), requestPlayback: rec('requestPlayback'), seekTo: rec('seekTo'), stop: rec('stop'),
    wasCancelled: () => false, // nothing was cancelled on this TV (tv-cancel-while-offline.test.js)
    lateSubtitles: rec('lateSubtitles'), selectMediaTrack: rec('selectMediaTrack')
  };
  vm.createContext(ctx);
  const a = source.indexOf('function requestPairingCode()');
  vm.runInContext(source.slice(a, source.indexOf('function stopPairCountdown', a)), ctx);
  const b = source.indexOf('function onMessage(m)');
  vm.runInContext(source.slice(b, source.indexOf('/* What the TV CLAIMS', b)), ctx);
  const sent = (type) => calls.filter((c) => c[0] === 'send' && c[1] === type).map((c) => c[2]);
  const did = (name) => calls.filter((c) => c[0] === name);
  return { ctx, store, calls, sent, did, msg: (m) => ctx.onMessage(m) };
}

test('page: a paired TV sends a challenge, and a Mac that cannot answer it gets nothing', () => {
  const p = page({ token: R.newToken() });
  const token = p.store.token;
  p.msg({ type: 'hello', sid: 's1', nonce: 'n1' });
  const auth = p.sent('auth')[0];
  assert.ok(auth, 'the TV did not authenticate');
  assert.match(auth.challenge, /^[0-9a-f]{32}$/);
  p.msg({ type: 'auth.ok', receiverId: 'lg-1' });                          // a fake: no proof at all
  p.msg({ type: 'auth.ok', receiverId: 'lg-1', proof: R.proofFor(token, 'n1') }); // a reflection
  assert.equal(p.ctx.authed, false, 'the TV trusted a Mac that proved nothing');
  assert.equal(p.did('announce').length, 0);
  assert.ok(p.did('ws.close').length >= 1, 'the TV kept talking to a Mac that failed to prove itself');
  p.msg({ type: 'load', url: 'http://evil/x.m3u8', mediaId: 'x' });
  p.msg({ type: 'play' }); p.msg({ type: 'seek', toSec: 10 }); p.msg({ type: 'stop' });
  assert.equal(p.did('load').length + p.did('requestPlayback').length + p.did('seekTo').length + p.did('stop').length, 0,
    'the TV obeyed an unauthenticated Mac');
});

test('page: an unsolicited pair.accepted cannot replace the credential', () => {
  const p = page({ token: 'the-real-token' });
  p.msg({ type: 'hello', sid: 's1', nonce: 'n1' });
  p.msg({ type: 'pair.accepted', receiverId: 'lg-1', token: 'attacker-token' });
  assert.equal(p.store.token, 'the-real-token');
  assert.equal(p.ctx.authed, false);
});

test('page: auth.failed keeps the credential and waits for the person, instead of re-pairing itself', () => {
  const p = page({ token: 'the-real-token' });
  p.msg({ type: 'hello', sid: 's1', nonce: 'n1' });
  p.msg({ type: 'auth.failed', reason: 'bad proof' });
  assert.equal(p.store.token, 'the-real-token', 'auth.failed from an unproven Mac wiped the credential');
  assert.equal(p.sent('pair.request').length, 0, 'the TV asked to pair without anyone pressing a button');
  // No film up: the home screen says why (refusal.js, tv-refusal-screens.test.js) instead of the pairing box.
  assert.equal(p.ctx.refusal, 'Spritz doesn\u2019t know this TV', 'the person is not told why');
  assert.equal(p.did('showPairing').length, 0);
  // ...and a pair.accepted now, still unasked, is ignored.
  p.msg({ type: 'pair.accepted', receiverId: 'lg-1', token: 'attacker-token' });
  assert.equal(p.store.token, 'the-real-token');
  // Holding a credential, the TV asks nobody, whatever calls for a code (receiver-takeover.test.js).
  p.ctx.requestPairingCode();
  assert.equal(p.sent('pair.request').length, 0);
  // The person presses "Pair again", which forgets the credential first: now the TV asks, and the answer is accepted.
  p.ctx.clearToken();
  p.ctx.requestPairingCode();
  assert.equal(p.sent('pair.request').length, 1);
  p.msg({ type: 'pair.accepted', receiverId: 'lg-1', token: 'fresh-token' });
  assert.equal(p.store.token, 'fresh-token');
  assert.equal(p.ctx.authed, true);
});

test('page: over a film, auth.failed shows the removed card and keeps the credential', () => {
  const p = page({ token: 'the-real-token' });
  p.msg({ type: 'hello', sid: 's1', nonce: 'n1' });
  p.ctx.media = { id: 'film' };
  p.msg({ type: 'auth.failed', reason: 'revoked' });
  assert.equal(p.store.token, 'the-real-token');
  assert.deepEqual(p.did('showRemovedOver'), [['showRemovedOver', 'revoked']], 'the card over the film');
  assert.equal(p.did('showPairing').length, 0, 'no pairing box until the person asks');
  assert.equal(p.sent('pair.request').length, 0);
});

test('page: the real Mac proves itself and is obeyed', () => {
  const { reg, token } = pairedRegistry();
  const p = page({ token });
  p.msg({ type: 'hello', sid: 's1', nonce: 'n1' });
  const auth = p.sent('auth')[0];
  const a = R.authenticate(reg, { receiverId: 'lg-1', nonce: 'n1', proof: auth.proof, challenge: auth.challenge });
  assert.equal(a.ok, true, 'the Mac rejected the TV');
  p.msg({ type: 'auth.ok', receiverId: 'lg-1', proof: a.controllerProof });
  assert.equal(p.ctx.authed, true);
  assert.equal(p.did('announce').length, 1);
  p.msg({ type: 'load', url: 'http://mac/m.m3u8', mediaId: 'm' });
  assert.equal(p.did('load').length, 1);
});

test('page: a first-run TV (no credential) still pairs the normal way', () => {
  const p = page({});
  p.msg({ type: 'hello', sid: 's1', nonce: 'n1' });
  assert.equal(p.sent('pair.request').length, 1);
  p.msg({ type: 'pair.accepted', receiverId: 'lg-1', token: 'new-token' });
  assert.equal(p.store.token, 'new-token');
  assert.equal(p.ctx.authed, true);
});

test('page: a new socket forgets an earlier pairing request', () => {
  const p = page({});
  p.msg({ type: 'hello', sid: 's1', nonce: 'n1' });          // asks to pair on socket 1
  p.store.token = 'paired-meanwhile';
  p.msg({ type: 'hello', sid: 's2', nonce: 'n2' });          // socket 2: holds a credential now
  p.msg({ type: 'pair.accepted', receiverId: 'lg-1', token: 'attacker-token' });
  assert.equal(p.store.token, 'paired-meanwhile', 'a pairing request from an earlier socket was honoured');
});

test('page: the receiver loads the trust module', () => {
  assert.match(source, /<script src="receiver-trust\.js"><\/script>/);
});

// ---- found on the LG (2026-12-03), with rc.17 and a hostile fake Mac -----------------------------

test('before the Mac has proved itself the TV says only hello, auth and pair.request', () => {
  for (const type of ['hello', 'auth', 'pair.request']) assert.equal(T.mayReport(type, false), true, type);
  for (const type of ['position', 'state', 'loaded', 'ready', 'capabilities', 'tracks', 'error', 'select-track']) {
    assert.equal(T.mayReport(type, false), false, type + ' would tell an unproven Mac what is playing');
    assert.equal(T.mayReport(type, true), true, type + ' blocked after authentication');
  }
});

// The page with its real send/setConn, an element store, and a socket that records what leaves.
function livePage({ token } = {}) {
  const els = {}, wire = [];
  const el = (id) => (els[id] = els[id] || { textContent: '', className: '', hidden: false, style: {} });
  const ctx = { note() {},
    window: { SpritzHmac: H }, SpritzReceiverTrust: T, SpritzHomeFlow: require('../webos-receiver/home-flow'), SpritzRefusal: require('../webos-receiver/refusal'), refusalView: null,
    JSON, Object, Date, PROTOCOL_VERSION: 1, RECONNECT_MIN: 1000, RECONNECT_MAX: 15000, backoff: 1000,
    sid: 's', NONCE: null, CHALLENGE: null, authed: false, pairRequested: false, lastCodeRequestAt: 0,
    media: { id: null }, video: { currentTime: 0, paused: true, ended: false }, lastState: 'idle', macLinked: false,
    RECEIVER_ID: 'lg-1', NAME: 'webOS TV', RECEIVER_VERSION: '0.6.0', filmTime: (n) => n, el,
    ws: { readyState: 1, send: (s) => wire.push(JSON.parse(s)), close() {} },
    readToken: () => token || null, writeToken() {}, clearToken() {},
    showPairing() {}, hidePairing() {}, refreshIdleActions() {}, rememberMacName() {}, macNameText: () => null, macHereName: () => null,
    macHost: 'own', rememberedHost: () => 'own', rememberHost() {}, // this TV's own Mac; two Macs: tv-keeps-its-mac.test.js
    announce() {}, startPairCountdown() {},
    load() {}, requestPlayback() {}, seekTo() {}, stop() {}, lateSubtitles() {}, selectMediaTrack() {}
  };
  vm.createContext(ctx);
  const cut = (from, to) => { const a = source.indexOf(from); vm.runInContext(source.slice(a, source.indexOf(to, a)), ctx); };
  cut('function send(type, fields)', 'function report(');
  cut('function setConn(on, text)', 'function onMessage(m)');
  cut('function requestPairingCode()', 'function stopPairCountdown');
  cut('function onMessage(m)', '/* What the TV CLAIMS');
  return { ctx, els, wire, types: () => wire.map((m) => m.type) };
}

test('page: nothing about the film leaves the TV before the Mac has proved itself', () => {
  const p = livePage({ token: 'tok' });
  assert.equal(p.ctx.send('position', { mediaId: 'm', currentTime: 12 }), false);
  assert.equal(p.ctx.send('state', { state: 'playing' }), false);
  assert.equal(p.ctx.send('auth', { proof: 'x' }), true);
  assert.deepEqual(p.types(), ['auth']);
  p.ctx.authed = true;
  assert.equal(p.ctx.send('position', { mediaId: 'm', currentTime: 12 }), true);
});

test('page: the reason a Mac was refused survives the socket closing', () => {
  const p = livePage({ token: 'tok' });
  p.ctx.onMessage({ type: 'hello', sid: 's', nonce: 'n' });
  p.ctx.onMessage({ type: 'auth.ok', receiverId: 'lg-1' });          // an old Mac: no proof
  p.ctx.setConn(false, 'Reconnecting…');                             // what onclose does next
  assert.match(p.els.conn.textContent, /Update Spritz on your Mac/);
});

test('page: a refusing Mac does not reset the reconnect backoff; a proven one does', () => {
  const { reg, token } = pairedRegistry();
  const p = livePage({ token });
  p.ctx.backoff = 9000;
  p.ctx.onMessage({ type: 'hello', sid: 's', nonce: 'n1' });
  p.ctx.onMessage({ type: 'auth.ok', receiverId: 'lg-1', proof: 'f'.repeat(64) });
  assert.equal(p.ctx.backoff, 9000, 'a refused Mac reset the backoff, so the TV would hammer it every second');
  p.ctx.onMessage({ type: 'hello', sid: 's', nonce: 'n2' });
  const auth = p.wire.filter((m) => m.type === 'auth').pop();
  const a = R.authenticate(reg, { receiverId: 'lg-1', nonce: 'n2', proof: auth.proof, challenge: auth.challenge });
  p.ctx.onMessage({ type: 'auth.ok', receiverId: 'lg-1', proof: a.controllerProof });
  assert.equal(p.ctx.authed, true);
  assert.equal(p.ctx.backoff, 1000);
  assert.doesNotMatch(p.els.conn.textContent, /Update Spritz|could not prove/, 'an old refusal stayed on screen after success');
});

test('page: opening a socket no longer resets the backoff by itself', () => {
  const a = source.indexOf('sock.onopen = function () {');
  const body = source.slice(a, source.indexOf('};', a));
  assert.doesNotMatch(body, /backoff = RECONNECT_MIN/);
});
