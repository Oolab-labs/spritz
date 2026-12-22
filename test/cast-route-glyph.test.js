'use strict';
// The casting overlay's icon: a line glyph for the route that is actually in use, whose badge moves while the TV
// is being reached and holds still once the TV is playing. Direction B (2026-12) gave DLNA and Spritz Receiver
// their own glyphs; they shared one 'tv' glyph before. See cast-icons-b.test.js for the icons themselves.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '../src/renderer');
const source = fs.readFileSync(path.join(dir, 'renderer.js'), 'utf8');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(dir, 'player.css'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

test('the overlay has one line glyph per route, and the old filled glyph is gone', () => {
  const overlay = html.slice(html.indexOf('<div id="casting-overlay"'), html.indexOf('id="cast-stop"'));
  for (const route of ['airplay', 'cast', 'dlna', 'receiver']) assert.match(overlay, new RegExp(`data-glyph="${route}"`), route);
  assert.doesNotMatch(overlay, /M3 13l5 5H3v-5z/);
  assert.doesNotMatch(overlay, /data-glyph="tv"/);
});

test('each way of casting names its route', () => {
  assert.match(slice('function enterCasting() {', '\n}'), /setCastRoute\('airplay'\)/);
  assert.match(slice('function enterReceiver(', '\n}'), /setCastRoute\('receiver'\)/);
  assert.match(slice('function enterChromecast(', '\n}'), /setCastRoute\(eng === 'dlna' \? 'dlna' : 'cast'\)/);
});

function overlay() {
  const cls = new Set(['hidden']);
  return { dataset: {}, classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) } };
}

test('the signal moves until the TV reports playback, then holds still', () => {
  const ctx = { paintNext() {}, castOverlay: overlay(), airPreparing: false, engine: 'chromecast', st: {}, resumeReady: false, currentKey: null,
    seek: {}, totEl: {}, curEl: {}, paint() {}, noteRemoteTime() {}, toPlayerTime: (t) => String(t), Date };
  vm.createContext(ctx);
  vm.runInContext(slice('function setCastRoute(', '\n}\n') + '\n}\n' + slice('function castReached(', '\n}\n') + '\n}\n'
    + slice('function updateRemoteTime(', '\n}\n') + '\n}\n', ctx);
  vm.runInContext("setCastRoute('cast')", ctx);
  assert.equal(ctx.castOverlay.dataset.route, 'cast');
  assert.equal(ctx.castOverlay.classList.contains('connecting'), true);
  vm.runInContext('updateRemoteTime(0, 634)', ctx);        // the TV has the film but has not started it
  assert.equal(ctx.castOverlay.classList.contains('connecting'), true);
  vm.runInContext('updateRemoteTime(2.5, 634)', ctx);      // its clock moves: it is playing
  assert.equal(ctx.castOverlay.classList.contains('connecting'), false);
  ctx.airPreparing = true; vm.runInContext("setCastRoute('airplay')", ctx);
  vm.runInContext('updateRemoteTime(1, 634)', ctx);        // AirPlay still getting the TV ready
  assert.equal(ctx.castOverlay.classList.contains('connecting'), true);
});

test('Spritz Receiver counts as playing once it reports this film playing', () => {
  assert.match(slice('activeReceiver.confirmed = true;', 'showIcon(st.paused'), /castReached\(\)/);
});

test('AirPlay getting the TV ready again moves the signal again', () => {
  assert.match(slice("case 'preparing':", 'break;'), /castOverlay\.classList\.add\('connecting'\)/);
});

test('the motion respects Reduce Motion', () => {
  assert.match(css, /prefers-reduced-motion[^{]*\{[^}]*#casting-overlay/);
});
