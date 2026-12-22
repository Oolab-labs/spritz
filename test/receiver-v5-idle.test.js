'use strict';
// TV v5, step T2: the screens a person sees before a film (assessment-2026-12/tv-redesign/v5), and
// the TV-lens bugs from assessment-2026-12/ui-ux-review.md (#5, #10, #11) that live on them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const body = source.slice(source.indexOf('</style>'), source.indexOf('<script', source.indexOf('</style>')));
const KEY = { OK: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, BACK: 461, PLAY: 415, PAUSE: 19, PLAYPAUSE: 179, STOP: 413, FF: 417, RW: 412 };

// A small DOM: elements by id, with focus, click and visibility.
function dom(ids) {
  const doc = { activeElement: null, listeners: {}, body: {} };
  const els = {};
  const make = (id) => ({ id, textContent: '', className: '', hidden: false, value: '', style: {}, parentNode: doc.body, clicks: 0,
    focus() { doc.activeElement = this; }, click() { this.clicks++; } });
  for (const id of ids) els[id] = make(id);
  const el = (id) => (els[id] = els[id] || make(id));
  doc.getElementById = el;
  doc.addEventListener = (t, fn) => { doc.listeners[t] = fn; };
  return { doc, els, el };
}
const cut = (ctx, from, to) => { const a = source.indexOf(from); assert.ok(a >= 0, from); vm.runInContext(source.slice(a, source.indexOf(to, a)), ctx); };

function idlePage({ media = { id: null } } = {}) {
  const { doc, els, el } = dom([]);
  const calls = [];
  const ctx = { note() {}, macNameText: () => null, pairingOver: () => el('pairbox').className === 'over' && el('pairbox').style.display !== 'none', document: doc, el, media, authed: false, refusal: null, refusalView: null, macLinked: false, macSearch: null, KEY, SpritzHomeFlow: require('../webos-receiver/home-flow'),
    stopPairCountdown() {}, togglePlayback() { calls.push('toggle'); }, stop() { calls.push('stop'); }, seekTo() { calls.push('seek'); },
    requestPlayback() { calls.push('play'); }, showUi() {}, noteRemoteActivity() {}, filmPanel: () => null, relativeSeekBase: () => 0, trackMenu: null, controlIds: [], window: {} };
  vm.createContext(ctx);
  cut(ctx, 'function showPairing(message, code)', 'function receiverId()');
  cut(ctx, 'function showFind(message)', '/* Typed address');
  cut(ctx, 'function idleControls()', 'function rememberHost(');
  cut(ctx, 'function setConn(on, text)', 'function onMessage(m)');
  const k = source.indexOf('var KEY_HELD_MS'); // with the few lines the handler counts on
  vm.runInContext(source.slice(k, source.indexOf('\n});', k) + 4), ctx);
  const press = (code, target) => { const e = { keyCode: code, target: target || doc.activeElement, prevented: false, preventDefault() { this.prevented = true; }, stopPropagation() {} }; doc.listeners.keydown(e); return e; };
  return { ctx, els, el, doc, calls, press };
}

test('status, find and pairing share one status line outside the boxes', () => {
  const line = body.slice(body.indexOf('id="statusline"'));
  assert.match(line.slice(0, 400), /id="dot"[\s\S]*id="conn"/);
  for (const box of ['statusbox', 'findbox', 'pairbox']) {
    const a = body.indexOf(`id="${box}"`);
    assert.ok(a > 0, box);
  }
  const sb = body.slice(body.indexOf('id="statusbox"'), body.indexOf('id="statusline"'));
  assert.doesNotMatch(sb, /id="conn"|class="rows"/, 'the key/value table is gone');
  assert.match(sb, /<h1 id="hint">/);
});

test('the pairing box lives outside #home, so it can show over a film (#home is hidden then)', () => {
  const home = body.slice(body.indexOf('<div id="home">'), body.indexOf('<div id="stage">'));
  assert.doesNotMatch(home, /id="pairbox"/);
  assert.match(body, /id="pairbox"/);
});

test('a pairing code takes focus when it appears, so the first OK does something', () => {
  const p = idlePage();
  p.el('pairbox').style.display = 'none';
  p.ctx.showPairing(null, '4821');
  assert.equal(p.doc.activeElement && p.doc.activeElement.id, 'new-code');
});

test('the find screen takes focus once when it appears, and a retry neither steals it nor wipes the error', () => {
  const p = idlePage();
  p.el('findbox').hidden = true;
  p.ctx.showFind();
  assert.equal(p.doc.activeElement.id, 'find-again', 'nothing typed yet: Search again');
  p.el('addr').focus(); p.el('addr').value = '192.168.1.2';
  p.ctx.showFind('Nothing answered at 192.168.1.2. Is Spritz open on that Mac?');
  p.ctx.showFind();                                   // what a failed background retry does
  assert.equal(p.doc.activeElement.id, 'addr', 'a retry moved focus out of the field being typed in');
  assert.match(p.els['addr-msg'].textContent, /Nothing answered/, 'a retry wiped the error');
});

test('a socket opening is not "Connected": the status waits until the Mac proves itself', () => {
  const a = source.indexOf('sock.onopen = function () {');
  assert.doesNotMatch(source.slice(a, source.indexOf('};', a)), /setConn\(true/);
  const p = idlePage();
  p.ctx.setConn(false, 'Connecting to 192.168.1.6…');
  assert.notEqual(p.els.dot.className, 'dot on');
  assert.notEqual(p.els.hint.textContent, 'Ready to play');
});

test('a refused Mac leaves Pair again and Change Mac on screen, with the reason as the headline', () => {
  const p = idlePage();
  p.ctx.refusal = 'This Mac could not prove it is the Spritz this TV is paired with';
  p.ctx.refusalOffersRepair = true;
  p.ctx.setConn(false, 'Reconnecting…');
  cut(p.ctx, 'function refreshIdleActions()', '/* Typed address');
  p.ctx.refreshIdleActions();
  assert.equal(p.els.statusactions.hidden, false);
  assert.equal(p.els.hint.textContent, p.ctx.refusal);
});

// UI scope 2026-12-15: a Mac too old to answer the TV's challenge put "Update Spritz on your Mac" up WITH Pair again,
// and Pair again deletes a credential that is still good: after updating the Mac the TV had to pair from scratch.
// Only a Mac that failed the proof (maybe not the paired Spritz) gets the buttons; an outdated one gets the reason.
test('"Update Spritz on your Mac" offers no Pair again, and does not delete the pairing', () => {
  const p = idlePage();
  cut(p.ctx, 'function refreshIdleActions()', '/* Typed address');
  const src = source.slice(source.indexOf("if (m.type === 'auth.ok')"), source.indexOf("if (m.type === 'auth.ok')") + 1600);
  assert.match(src, /refusalOffersRepair = !!m\.proof/, 'which refusal it was is kept beside the reason');
  p.ctx.media = { id: null };
  p.ctx.refusal = 'Update Spritz on your Mac to use this version of Spritz Receiver';
  p.ctx.refusalOffersRepair = false;
  p.ctx.refreshIdleActions();
  assert.equal(p.el('statusactions').hidden, true, 'an outdated Mac was offered a one-press unpair');
  p.ctx.refusal = 'This Mac could not prove it is the Spritz this TV is paired with';
  p.ctx.refusalOffersRepair = true;
  p.ctx.refreshIdleActions();
  assert.equal(p.el('statusactions').hidden, false, 'a Mac that failed the proof still gets Pair again and Change Mac');
});

// rc.19 audit #3 (LG, 2026-12-08): on Ready nothing had focus, so Down then OK hit "Pair again" and cleared
// the credential with no confirmation. The buttons exist for a refused Mac (PR #75), not for a healthy one.
test('a connected, trusted Mac on Ready shows no Pair again or Change Mac', () => {
  const p = idlePage();
  cut(p.ctx, 'function refreshIdleActions()', '/* Typed address');
  p.ctx.authed = true; p.ctx.refusal = null; p.ctx.media = { id: null };
  p.el('statusactions').hidden = false;
  p.ctx.refreshIdleActions();
  assert.equal(p.el('statusactions').hidden, true, 'Ready offered a one-press unpair');
});

test('no raw reason codes on screen', () => {
  for (const s of ["'Spritz on this Mac did not accept this TV (' + (m.reason", "'Pairing needed (' + (m.reason", "'Pairing declined: ' + (m.reason"])
    assert.equal(source.includes(s), false, s);
});

test('mid-film pairing: the remote reaches Get a new code, OK does not toggle the film, Back dismisses without stopping', () => {
  const p = idlePage({ media: { id: 'film' } });
  p.el('pairbox').style.display = 'none';
  p.ctx.showPairing('Spritz on this Mac did not accept this TV. Choose “Get a new code” to pair again.');
  assert.equal(p.els.pairbox.className, 'over');
  assert.equal(p.doc.activeElement.id, 'new-code');
  p.press(KEY.OK);
  assert.equal(p.els['new-code'].clicks, 1);
  p.press(KEY.LEFT); p.press(KEY.RIGHT);
  assert.deepEqual(p.calls, [], 'keys reached the film behind the overlay');
  p.press(KEY.BACK);
  assert.equal(p.els.pairbox.style.display, 'none');
  assert.deepEqual(p.calls, [], 'Back stopped the film');
});
