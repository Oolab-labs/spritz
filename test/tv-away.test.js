'use strict';
// "The TV left Spritz" (scope SCOPE-tv-platform-2026-12-21 item 6; LG docs review L1/L6): Home, another input or
// another app suspends the page, and the Mac used to find out only when the socket timed out, showing a film
// "playing" that the TV had frozen. The page now says so at once (`away`), and again when it comes back.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const proto = require('../src/main/receiver-protocol');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');

test('protocol: away carries one boolean and is only valid from a TV', () => {
  const m = proto.away('s', { hidden: true });
  assert.equal(m.hidden, true);
  assert.equal(proto.parse(proto.serialize(m)).ok, true);
  assert.equal(proto.parse(proto.serialize(Object.assign(m, { hidden: 'yes' }))).ok, false);
  assert.equal(proto.PRE_AUTH_ALLOWED.includes('away'), false);
});

function tvPage(hidden) {
  const sent = [], listeners = {};
  const doc = { hidden, addEventListener: (t, fn) => { (listeners[t] = listeners[t] || []).push(fn); } };
  const ctx = { document: doc, send: (type, body) => { sent.push(JSON.parse(JSON.stringify({ type, body }))); return true; }, authed: true };
  ctx.window = ctx; ctx.addEventListener = doc.addEventListener;
  vm.createContext(ctx);
  const i = html.indexOf('/* The TV left Spritz'), j = html.indexOf('/* end The TV left Spritz */');
  assert.ok(i > 0 && j > i, 'block present');
  vm.runInContext(html.slice(i, j), ctx);
  const fire = (t, h) => { doc.hidden = h; (listeners[t] || []).forEach((fn) => fn({})); };
  return { sent, fire, ctx };
}

test('TV: hidden says away at once, visible says back, each only on a change', () => {
  const p = tvPage(false);
  p.fire('visibilitychange', true);
  p.fire('webkitvisibilitychange', true);
  p.fire('visibilitychange', false);
  p.fire('webOSRelaunch', false);
  assert.deepEqual(p.sent, [{ type: 'away', body: { hidden: true } }, { type: 'away', body: { hidden: false } }]);
});

test('TV: a relaunch while away counts as back', () => {
  const p = tvPage(false);
  p.fire('visibilitychange', true);
  p.ctx.document.hidden = false;
  p.fire('webOSRelaunch', false);
  assert.deepEqual(p.sent.map((s) => s.body.hidden), [true, false]);
});

function mac({ engine = 'receiver', id = 'lg-1' } = {}) {
  const text = { textContent: 'Playing on Living Room' };
  const ctx = { engine, activeReceiver: { id, mediaId: 'm1', source: 1 }, sourceIntent: 1, st: { paused: false },
    receiverTargets: [{ id: 'lg-1', name: 'Living Room' }], castOverlay: { querySelector: () => text } };
  vm.createContext(ctx);
  const i = renderer.indexOf('// ---- TV left Spritz'), j = renderer.indexOf('// ---- end TV left Spritz ----');
  assert.ok(i > 0 && j > i, 'block present');
  vm.runInContext(renderer.slice(i, j), ctx);
  return { ctx, text };
}

test('Mac: the cast line says the TV left, the film shows paused, and it comes back', () => {
  const m = mac();
  m.ctx.tvAway({ receiverId: 'lg-1', hidden: true });
  assert.equal(m.text.textContent, 'Living Room left Spritz · paused there');
  assert.equal(m.ctx.st.paused, true);
  assert.equal(m.ctx.activeReceiver.away, true);
  m.ctx.tvAway({ receiverId: 'lg-1', hidden: false });
  assert.equal(m.text.textContent, 'Playing on Living Room');
  assert.equal(m.ctx.activeReceiver.away, false);
});

test('Mac: another TV, or no cast to the TV, changes nothing', () => {
  const a = mac(); a.ctx.tvAway({ receiverId: 'lg-2', hidden: true });
  assert.equal(a.text.textContent, 'Playing on Living Room');
  const b = mac({ engine: 'mpv' }); b.ctx.tvAway({ receiverId: 'lg-1', hidden: true });
  assert.equal(b.text.textContent, 'Playing on Living Room');
});

test('Mac: if the TV closes Spritz after leaving, the hand-back note says it left', () => {
  const fn = (name) => { const a = renderer.indexOf('function ' + name + '('), b = renderer.indexOf('\n}\n', a); assert.ok(a >= 0 && b > a, name); return renderer.slice(a, b + 2); };
  const calls = [];
  const ctx = { activeReceiver: { id: 'lg-1', away: true, source: 2, position: 67 }, sourceIntent: 1, setPlaybackEngine() {}, document: { body: { classList: { remove() {} } } },
    castOverlay: { classList: { add() {} } }, volSlider: {}, muteBtn: {}, refreshCast() {}, saveProgress() {}, restoreReceiverPosition: (...a) => calls.push(a) };
  vm.createContext(ctx);
  vm.runInContext(fn('releaseFromReceiver') + 'sourceIntent = 2; releaseFromReceiver();', ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [[67, false, 'away']]);
  const el = { textContent: '' };
  const c = { handBackNote: { at: 67, away: true }, st: {}, showIcon() {}, soda: { player: { playbackActive() {} } }, handBackText: el, handBackIc: null,
    handBackEl: { classList: { remove() {} } }, toPlayerTime: () => '1:07', SpritzCastIcons: { svg: () => '' } };
  vm.createContext(c); vm.runInContext(fn('showHandBack') + 'showHandBack()', c);
  assert.equal(el.textContent, 'The TV left Spritz. Paused here at 1:07.');
});

// Review 2026-12-21 #1: after Home the socket is usually down when the page comes back, so the "back" message failed
// and nothing re-sent it: the Mac kept "left Spritz" and the next Home press was never reported.
test('TV: a failed send is retried on reconnect, and the next Home press is still reported', () => {
  const p = tvPage(false);
  let up = true;
  p.ctx.send = (type, body) => { if (!up) return false; p.sent.push(JSON.parse(JSON.stringify({ type, body }))); return true; };
  p.fire('visibilitychange', true);          // Home: sent
  up = false;
  p.fire('visibilitychange', false);         // back, socket still down: lost
  up = true;
  p.ctx.flushAway();                          // the socket is proven again (announce)
  p.fire('visibilitychange', true);           // Home again
  assert.deepEqual(p.sent.map((s) => s.body.hidden), [true, false, true]);
});

test('Mac: the TV reporting this film playing ends a stuck "left Spritz"', () => {
  const m = mac();
  m.ctx.tvAway({ receiverId: 'lg-1', hidden: true });
  m.ctx.awayHeardPlaying({ state: 'paused' });
  assert.equal(m.ctx.activeReceiver.away, true, 'paused says nothing about being back');
  m.ctx.awayHeardPlaying({ state: 'playing' });
  assert.equal(m.ctx.activeReceiver.away, false);
  assert.equal(m.text.textContent, 'Playing on Living Room');
  assert.match(renderer, /if \(p\.state === 'ended'\)[^\n]*\n[^\n]*\n?[\s\S]{0,400}awayHeardPlaying\(p\)/, 'syncReceiverPlayback calls it for this film');
});
