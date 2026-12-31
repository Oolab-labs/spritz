'use strict';

// Up next in the home layout (step 4 of the TV app plan; approved mockup tv-redesign/whole-app: `upnext`).
//
//   It was a card in the bottom-right corner, with a bar of its own under two buttons. Now it stands where the home
//   screen's words stand, over the ended film's last frame, under the same shade as the home picture.
//   The seconds are in the line over the name ("Up next in 6"), the button says "Play now", and the countdown runs
//   along that button's lower edge. The other button says "Not now" and still sends the TV home.
//   "Still watching?" keeps its words and has no countdown.
//   A name with an episode code is one line when it fits; when it does not, it keeps its two lines (the show part, then
//   from the code on), so the code is never what gets cut.
//   The film's last frame can be white, so the words keep to the width and the white the home picture's words have.
//
// upnext.js for the words; the whole TV page, run as written, for what it draws; the page's styles for where.

const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { tv, film } = require('./helpers/tv-page');
const UpNext = require('../webos-receiver/upnext.js');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const css = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
const rule = (sel) => { const at = css.indexOf('\n  ' + sel + ' {'); assert.ok(at >= 0, 'a rule for ' + sel); return css.slice(at, css.indexOf('}', at) + 1); };
const prop = (sel, name) => { const m = new RegExp('[{;]\\s*' + name + ':\\s*([^;}]+)').exec(rule(sel)); return m ? m[1].trim() : null; };

const CARD = { type: 'upnext', title: 'Example Show · S01E06', detail: '42 min', seconds: 8, left: 6, still: false };
function upNext(card = CARD, before) {
  const t = tv(); t.run('macAnswers = true'); film(t);
  t.v.ended = t.v.paused = true; t.v.L.ended.forEach((f) => f({}));
  if (before) before(t);
  t.msg(card); t.sent.length = 0;
  return t;
}

test('the words: the seconds over the name, "Play now" and "Not now"', () => {
  const v = UpNext.view({ title: 'Show S01E02', detail: 'Next in this folder', left: 5, seconds: 8, still: false });
  assert.deepEqual([v.kicker, v.name, v.detail, v.primary, v.secondary], ['Up next in 5', 'Show S01E02', 'Next in this folder', 'Play now', 'Not now']);
  assert.equal(v.fill, ((8 - 5 + 1) / 8 * 100) + '%', 'the countdown itself is as it was');
  assert.equal(UpNext.view({ title: 'F', left: 0, seconds: 8 }).kicker, 'Up next', 'no seconds to name: no number');
  const s = UpNext.view({ title: 'Show S01E05', detail: '3 episodes in a row', left: 8, seconds: 8, still: true });
  assert.deepEqual([s.kicker, s.name, s.primary, s.secondary, s.fill], ['Up next · Show S01E05', 'Still watching?', 'Keep watching', 'Stop', null]);
});

test('the page draws them, and "Not now" still sends the TV home', () => {
  const t = upNext();
  assert.equal(t.el('upnext').hidden, false);
  assert.deepEqual(['upnext-k', 'upnext-name', 'upnext-from', 'upnext-go', 'upnext-cancel'].map((id) => t.el(id).textContent),
    ['Up next in 6', 'Example Show · S01E06', '42 min', 'Play now', 'Not now']);
  assert.equal(t.focus(), 'upnext-go');
  assert.match(String(t.el('upnext-fill').style.transform), /^scaleX\(0\.375\)$/, 'three of eight seconds gone, along the button');
  t.msg(Object.assign({}, CARD, { left: 5 }));
  assert.equal(t.el('upnext-k').textContent, 'Up next in 5');
  assert.equal(t.el('upnext-go').textContent, 'Play now', 'the button does not change each second');
  t.el('upnext-cancel').click();
  assert.deepEqual(t.sent.filter(([type]) => type === 'upnext').map(([, f]) => f.choice), ['cancel']);
  assert.equal(t.el('upnext').hidden, true);
});

test('"Still watching?" has no countdown on its button', () => {
  const t = upNext(Object.assign({}, CARD, { still: true, detail: '3 episodes in a row' }));
  assert.deepEqual(['upnext-k', 'upnext-name', 'upnext-go', 'upnext-cancel'].map((id) => t.el(id).textContent),
    ['Up next · Example Show · S01E06', 'Still watching?', 'Keep watching', 'Stop']);
  assert.equal(t.el('upnext-bar').style.display, 'none');
});

// As on the TV: an element that is not shown has no height. The name is measured, so it must be shown first.
const tall = (px) => (t) => Object.defineProperty(t.el('upnext-name'), 'offsetHeight', { get: () => (t.el('upnext').hidden ? 0 : px) });
test('a name with an episode code is one line when it fits, and two when it does not, from the first second', () => {
  const fits = upNext(CARD, tall(72));
  assert.equal(fits.el('upnext-name').className, '');
  assert.equal(fits.el('upnext-name').textContent, 'Example Show · S01E06');
  const long = 'The.Show.Name.US.2019.S01E03.Nobody.Comes.Back.1080p.mkv';
  const wraps = upNext(Object.assign({}, CARD, { title: long }), tall(216));
  assert.equal(wraps.el('upnext-name').className, 'split', 'on the first message, not a second later');
  assert.deepEqual(wraps.el('upnext-name').children.map((c) => c.textContent), ['The.Show.Name.US.2019.', 'S01E03.Nobody.Comes.Back.1080p.mkv']);
  const noCode = upNext(Object.assign({}, CARD, { title: 'A Very Long Film Name Without Any Episode Code In It At All (2019)' }), tall(144));
  assert.equal(noCode.el('upnext-name').className, '', 'nothing to split at: it wraps, as on the home screen');
});

test('it stands where the home screen\'s words stand, without a box', () => {
  for (const name of ['left', 'bottom', 'width']) assert.equal(prop('#upnext', name), prop('#carry', name), name + ' as #carry');
  assert.equal(prop('#upnext', 'background'), null, 'no panel behind it');
  assert.equal(prop('#upnext', 'padding'), null);
  assert.equal(prop('#upnext', 'border-radius'), null);
  assert.match(prop('#upnext-name', 'font'), /^600 var\(--t1\)\/72px var\(--f\)$/, 'the name in the home screen\'s size');
  assert.equal(prop('#upnext-name', 'font'), prop('#carry .n', 'font'));
});

test('the film\'s last frame is under the home picture\'s shade while the card is up', () => {
  assert.equal(prop('#upnext-shade', 'background'), prop('#still-shade', 'background'), 'one shade for both');
  assert.equal(prop('#upnext-shade', 'pointer-events'), 'none');
  assert.equal(prop('#upnext-shade', 'opacity'), '0');
  assert.equal(prop('#stage.upnext #upnext-shade', 'opacity'), '1');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^@]*#upnext-shade \{ transition: none; \}/);
  assert.ok(html.indexOf('id="upnext-shade"') > 0 && html.indexOf('id="upnext-shade"') < html.indexOf('id="upnext"'), 'under the words in the page');
  const t = upNext();
  assert.ok(t.el('stage').classList.contains('upnext'), 'the page marks the stage while the card is up');
  t.el('upnext-cancel').click();
  assert.ok(!t.el('stage').classList.contains('upnext'));
});

test('over a frame that may be white, the words are as wide and as white as over the home picture', () => {
  const words = '#upnext .kicker, #upnext-name, #upnext-from';
  const home = '#still.on ~ #carry .k, #still.on ~ #carry .n, #still.on ~ #carry .w';
  assert.equal(prop(words, 'max-width'), prop(home, 'max-width'));
  assert.equal(prop(words, 'max-width'), '754px');
  assert.equal(prop(words, 'color'), 'var(--ink)');
});

test('the countdown runs along the lower edge of the Play now button, inside its shape', () => {
  const m = /<span id="upnext-count"><button id="upnext-go" type="button"><\/button><span id="upnext-bar" class="bar"><i id="upnext-fill"><\/i><\/span><\/span><button id="upnext-cancel" type="button"><\/button>/.exec(html);
  assert.ok(m, 'the bar sits with the button, not in it (the button keeps plain words) and not under both');
  assert.equal(prop('#upnext-count', 'position'), 'relative');
  assert.equal(prop('#upnext-count', 'overflow'), 'hidden');
  assert.equal(prop('#upnext-count', 'border-radius'), '38px', 'the button\'s own shape cuts the bar\'s ends');
  assert.deepEqual(['position', 'left', 'right', 'bottom', 'pointer-events'].map((n) => prop('#upnext-bar', n)), ['absolute', '0', '0', '0', 'none']);
  assert.equal(prop('#upnext-bar', 'background'), 'none', 'no track: only the seconds gone');
});
