'use strict';

// The TV's home screen shows the frame where you stopped, full screen, behind its words (step 3 of the TV app plan,
// part 4; approved mockup tv-redesign/whole-app: `home`, `homerow`, `homeplain`).
//
//   The Mac sends a token for a film (`laststill`). The TV builds the address itself, from the Mac it is connected to
//   and the port it already uses, and fetches the picture ahead. Nothing in the message is ever used as an address.
//   The picture of the film in hand shows once it has loaded; a film without one has the plain home.
//   Moving along the row changes it. Losing the Mac, a refusal and the pairing screen take it away.
//   A new list keeps the pictures it had for a moment, so the screen does not blink; one the Mac does not name again
//   within 10 s goes.
//   Over a picture the words keep to where the shade holds 4.5:1 against a white film (BUILD-PLAN.md).
//
// The whole TV page, run as written, with a stand-in for the pictures it asks for.

const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { tv, film } = require('./helpers/tv-page');

const NOW = 1e6, one = (id, title, more) => Object.assign({ id, title, positionSec: 1560, durationSec: 2520, at: NOW }, more);
const A = one('a'.repeat(16), 'Example Show · S01E05'), B = one('b'.repeat(16), 'Big Buck Bunny'), C = one('c'.repeat(16), 'Third Film');
const list = (first, ...more) => Object.assign({ type: 'lastwatched' }, first, more.length ? { more } : {});
const TA = '1a'.repeat(16), TB = '2b'.repeat(16), TC = '3c'.repeat(16);
const still = (o, token) => ({ type: 'laststill', id: o.id, still: token });

function home(m = list(A, B, C)) {
  const t = tv(); t.run("macAnswers = true; localStorage.setItem('spritz.macName', 'Living Room Mac'); macHost = '192.168.1.50'; PORT = 49152; setConn(true, null)"); t.tick(3000);
  if (m) t.msg(m); t.sent.length = 0;
  return Object.assign(t, {
    // The picture on screen: the address of the one shown, or null for the plain home.
    // (The page marks its own layer, #still, and the words' rule hangs off that: #home's class is set whole elsewhere.)
    shown: () => (t.el('still').className === 'on' && t.el('still-pic').children.length ? t.el('still-pic').children[0].src : null),
    plain: () => t.el('still').className !== 'on',
    asked: () => t.images.map((i) => i.src),
    arrive: (token) => t.images.filter((i) => i.src.includes(token)).forEach((i) => i.onload && i.onload()),
    fail: (token) => t.images.filter((i) => i.src.includes(token)).forEach((i) => i.onerror && i.onerror())
  });
}
const urlOf = (token) => 'http://192.168.1.50:49152/still/' + token + '.jpg';

test('the picture is fetched from the Mac the TV is connected to, at once, and shown when it has arrived', () => {
  const t = home();
  assert.equal(t.shown(), null); assert.equal(t.plain(), true);
  t.msg(still(A, TA));
  assert.deepEqual(t.asked(), [urlOf(TA)], 'the address is made here: the connected Mac, the port in use, the token');
  assert.equal(t.shown(), null, 'not shown before it has arrived');
  t.arrive(TA);
  assert.equal(t.shown(), urlOf(TA));
  assert.equal(t.plain(), false);
  assert.equal(t.sent.length, 0, 'the Mac is told nothing');
});

test('nothing in the message is used as an address, and only a token of 32 hex characters counts', () => {
  const t = home();
  for (const bad of ['http://elsewhere.test/x.jpg', '//elsewhere.test/x', TA.toUpperCase(), TA.slice(1), TA + 'a', '../' + TA.slice(3), '', null, 7, { toString: () => TA }]) t.msg({ type: 'laststill', id: A.id, still: bad });
  assert.deepEqual(t.asked(), []);
  t.msg({ type: 'laststill', id: 'f'.repeat(16), still: TA });
  assert.deepEqual(t.asked(), [], 'a film that is not in the list');
  t.msg({ type: 'laststill', still: TA });
  assert.deepEqual(t.asked(), []);
});

test('pictures are fetched ahead, and moving along the row changes the one on screen', () => {
  const t = home();
  t.msg(still(A, TA)); t.msg(still(C, TC));
  assert.deepEqual(t.asked(), [urlOf(TA), urlOf(TC)], 'both at once, not when their film comes into hand');
  t.arrive(TA); t.arrive(TC);
  assert.equal(t.shown(), urlOf(TA));
  t.press('DOWN'); t.press('RIGHT');                      // to the row, then on to the second film
  assert.equal(t.el('carry-name').textContent.replace(/\u200b/g, ''), 'Big Buck Bunny');
  assert.equal(t.shown(), null, 'a film without a picture has the plain home'); assert.equal(t.plain(), true);
  t.press('RIGHT');
  assert.equal(t.shown(), urlOf(TC));
  t.press('LEFT'); t.press('LEFT');
  assert.equal(t.shown(), urlOf(TA));
  assert.equal(t.asked().length, 2, 'nothing is fetched again for it');
});

test('a newer picture of the same film takes the old one\'s place once it has arrived', () => {
  const t = home(); t.msg(still(A, TA)); t.arrive(TA);
  t.msg(still(A, TB));
  assert.equal(t.shown(), urlOf(TA), 'the old one stays until the new one is here');
  t.arrive(TB);
  assert.equal(t.shown(), urlOf(TB));
});

test('a picture that does not arrive leaves the home plain, and a later one is tried', () => {
  const t = home(); t.msg(still(A, TA)); t.fail(TA);
  assert.equal(t.shown(), null); assert.equal(t.plain(), true);
  t.msg(still(A, TA));
  assert.equal(t.asked().length, 2, 'asked again when the Mac names it again');
  t.arrive(TA); assert.equal(t.shown(), urlOf(TA));
});

test('losing the Mac, a refusal and the pairing screen take the picture away', () => {
  const lost = home(); lost.msg(still(A, TA)); lost.arrive(TA); assert.ok(lost.shown());
  lost.run('setConn(false, null)');
  assert.equal(lost.shown(), null, 'the Mac has gone'); assert.equal(lost.plain(), true);

  const refused = home(); refused.msg(still(A, TA)); refused.arrive(TA);
  refused.run("refusal = 'This Mac could not prove it is the Spritz this TV is paired with'; paintCarry()");
  assert.equal(refused.shown(), null, 'a Mac that was refused');

  const pairing = home(); pairing.msg(still(A, TA)); pairing.arrive(TA);
  pairing.run("authed = false; showPairing('Enter this code in Spritz on your Mac', '1234')");
  assert.equal(pairing.shown(), null, 'the code screen never has a film behind it');
});

test('a film takes the picture away, and the list after it brings it back without a blink', () => {
  const t = home(); t.msg(still(A, TA)); t.arrive(TA);
  film(t);
  assert.equal(t.shown(), null, 'during a film');
  t.run('stop()'); t.tick(1600);
  t.msg(list(A, B, C));
  assert.equal(t.shown(), urlOf(TA), 'the list is back: the picture it had shows at once');
  t.msg(still(A, TB)); t.arrive(TB);
  assert.equal(t.shown(), urlOf(TB), 'and the Mac\'s new one takes its place');
  t.tick(11000);
  assert.equal(t.shown(), urlOf(TB), 'a picture the Mac has named again stays');
});

test('a picture the Mac does not name again within 10 s of a new list goes', () => {
  const t = home(); t.msg(still(A, TA)); t.arrive(TA);
  t.msg(list(A, B, C));                         // the switch on the Mac was turned off, say: a list, and no pictures
  assert.equal(t.shown(), urlOf(TA), 'for a moment');
  t.tick(9000); assert.equal(t.shown(), urlOf(TA));
  t.tick(1500);
  assert.equal(t.shown(), null, 'not named again: gone'); assert.equal(t.plain(), true);
});

test('a film that has left the list takes its picture with it; another Mac starts with none', () => {
  const t = home(); t.msg(still(A, TA)); t.msg(still(B, TB)); t.arrive(TA); t.arrive(TB);
  t.msg(list(B, C));
  assert.equal(t.el('carry-name').textContent.replace(/\u200b/g, ''), 'Big Buck Bunny');
  assert.equal(t.shown(), urlOf(TB));
  t.run('carryForget()');
  t.msg(list(B, C));                            // another Mac happens to offer a film under the same id
  assert.equal(t.shown(), null, 'nothing of the Mac before stays');
  assert.equal(t.asked().length, 2, 'and nothing is fetched for it until that Mac names a picture');
});

// ---- how it is drawn (the page's own styles) ----

const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const rule = (sel) => { const m = new RegExp('(?:^|\\n)\\s*' + sel.replace(/[.#()[\]]/g, '\\$&') + '\\s*\\{([^}]*)\\}').exec(html); assert.ok(m, 'the page has a rule for ' + sel); return m[1]; };

test('the picture is under the words and the buttons, takes no pointer, and changes with a cut where motion is reduced', () => {
  assert.ok(html.indexOf('id="still"') < html.indexOf('class="brand"'), 'first in the home screen, so everything else is drawn over it');
  assert.ok(html.indexOf('id="still"') > html.indexOf('<div id="home"'));
  assert.match(rule('#still'), /pointer-events:\s*none/, 'the Magic Remote\'s pointer goes through it');
  assert.match(html, /@media \(prefers-reduced-motion: reduce\) \{[^}]*#still \{ transition: none; \}/);
});

// Contrast of two colours (WCAG): 1 to 21.
const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const lum = (rgb) => 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
// The stops of a linear-gradient of one colour: [[position 0..1, alpha], ...], positions filled in as CSS does.
function stops(gradient) {
  const out = [...gradient.matchAll(/rgba\(0,\s*0,\s*0,\s*([0-9.]+)\)(?:\s+([0-9.]+)%)?/g)].map((m) => [m[2] === undefined ? null : +m[2] / 100, +m[1]]);
  if (out[0][0] === null) out[0][0] = 0; if (out[out.length - 1][0] === null) out[out.length - 1][0] = 1;
  return out;
}
const alphaAt = (s, x) => { for (let i = 1; i < s.length; i++) if (x <= s[i][0]) { const [x0, a0] = s[i - 1], [x1, a1] = s[i]; return a0 + (a1 - a0) * (x - x0) / (x1 - x0 || 1); } return s[s.length - 1][1]; };

test('over a white film the words keep 4.5:1, wherever in their box they are', () => {
  const shade = rule('#still-shade');
  const [across, down] = shade.split('linear-gradient(').slice(1);
  assert.match(across, /^90deg/, 'the first gradient runs across the screen');
  const sx = stops(across), sy = stops(down);
  assert.ok(sx.length >= 3 && sy.length >= 4, 'the stops were read');
  // Where the words are: from the safe edge to the width the page gives them over a picture; from the top of the panel
  // to its bottom. #carry sits 352 px above the bottom edge and is at most 12 + 42 + 10 + 216 + 54 + 24 + 76 px tall.
  const safe = +/--safe:\s*(\d+)px/.exec(html)[1];
  const width = +/#still\.on ~ #carry \.k, #still\.on ~ #carry \.n, #still\.on ~ #carry \.w \{[^}]*max-width:\s*(\d+)px/.exec(html)[1];
  assert.ok(width >= 600, 'the words still have room: ' + width + 'px');
  const ink = [255, 255, 255];
  assert.match(rule('#still.on ~ #carry .k, #still.on ~ #carry .n, #still.on ~ #carry .w'), /color:\s*var\(--ink\)/, 'over a picture every line of words is drawn in full white');
  assert.ok(html.indexOf('id="still"') < html.indexOf('id="carry"'), 'the rule needs the picture\'s layer before the words in the page');
  let worst = 99, where = null;
  for (let x = safe; x <= safe + width; x += 2) for (let y = 1080 - 352 - 434; y <= 1080 - 352; y += 2) {
    const a = 1 - (1 - alphaAt(sx, x / 1920)) * (1 - alphaAt(sy, y / 1080));
    const under = [0, 0, 0].map((c) => c * a + 255 * (1 - a)); // the black shade over a white film
    const k = contrast(ink, under);
    if (k < worst) { worst = k; where = [x, y]; }
  }
  assert.ok(worst >= 4.5, 'the lowest contrast in the words\' box is ' + worst.toFixed(2) + ':1, at ' + where);
});
