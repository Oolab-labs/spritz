'use strict';

// "Can't play" in the home layout, in plain words (step 4 of the TV app plan, second half, part A; approved mockups
// tv-redesign/whole-app `cantplay` and polish-round `cantplay-format`, `cantplay-stopped`).
//
//   The screen said "Can't play", the file name and "Playback error 4 — Format error". The number means nothing on a
//   sofa. Now it says what happened: "This TV can't play it" for a film that never got going, "The film stopped" for
//   one that broke part of the way in, with where it stopped. The error still goes to the Mac, number and all.
//   The words stand where the home screen's words stand, with the home screen's amber mark, over the home picture's
//   shade: what is left of the film behind them can be bright.
//   "Spritz stopped" and "Didn't start" keep their words, in the same layout.
//   Back is as it was. (Try again and a simpler version are parts B and C: they need the Mac.)
//
// cant-play.js for the words; the whole TV page, run as written; the page's styles for where.

const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { tv, film } = require('./helpers/tv-page');
const CantPlay = require('../webos-receiver/cant-play.js');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const css = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
const rule = (sel) => { const at = css.indexOf('\n  ' + sel + ' {'); assert.ok(at >= 0, 'a rule for ' + sel); return css.slice(at, css.indexOf('}', at) + 1); };
const prop = (sel, name) => { const m = new RegExp('[{;]\\s*' + name + ':\\s*([^;}]+)').exec(rule(sel)); return m ? m[1].trim() : null; };

const FORMAT = ['This TV can’t play it', 'It’s in a format this TV doesn’t support.\nYou can still watch it on your Mac.'];
const said = (t) => [t.el('fail-eyebrow').textContent, t.el('fail-code').textContent];
// A film on the TV with a Mac that answers. Its picture jumps to `from` (where you stopped), plays `sec` seconds by
// itself, and then the player reports an error.
function failing({ from, sec = 0, jump } = {}) {
  const t = tv(); film(t);
  const at = (x) => { t.v.currentTime = x; t.v.L.timeupdate.forEach((f) => f({})); };
  if (from !== undefined) { at(0); at(from); for (let i = 1; i <= sec; i++) at(from + i); if (jump) at(from + sec + jump); }
  t.sent.length = 0;
  t.v.error = { code: 4, message: 'MEDIA_ELEMENT_ERROR: Format error' }; t.v.L.error.forEach((f) => f({}));
  return t;
}

test('the words: never got going, or broke part of the way in', () => {
  assert.deepEqual([CantPlay.view(null, null).eyebrow, CantPlay.view(null, null).lines.join('\n')], FORMAT);
  assert.equal(CantPlay.view(3, 1203).kind, 'format', 'a few seconds of picture is not "part of the way in"');
  const s = CantPlay.view(12, 1570);
  assert.deepEqual([s.kind, s.eyebrow, s.lines], ['stopped', 'The film stopped', ['Something went wrong part of the way in.', 'Go back to carry on from 26:10.']]);
  assert.equal(CantPlay.view(4000, 3725).lines[1], 'Go back to carry on from 1:02:05.');
  assert.equal(CantPlay.view(40, null).lines[1], 'Go back to play it again.', 'no place known: no number made up');
  for (const v of [CantPlay.view(null, null), s]) assert.doesNotMatch(v.eyebrow + v.lines.join(' '), /error|\d{1,2}\s*[—-]|MEDIA_/i);
});

test('a film that never got going: plain words, no error number, and the Mac still gets the number', () => {
  const t = failing();
  assert.equal(t.el('fail').hidden, false);
  assert.deepEqual(said(t), FORMAT);
  assert.doesNotMatch(said(t).join(' '), /Playback error|Format error|\b4\b/);
  assert.equal(t.el('fail-lede').hidden, true, 'the two lines are the whole of it');
  const told = t.sent.filter(([type]) => type === 'error').map(([, f]) => [f.code, f.fatal]);
  assert.deepEqual(told, [['4', true]], 'the report to the Mac is as it was');
  assert.equal(t.focus(), 'fail-back');
});

test('a film that broke part of the way in says so, and where', () => {
  const t = failing({ from: 1500, sec: 70 });
  assert.deepEqual(said(t), ['The film stopped', 'Something went wrong part of the way in.\nGo back to carry on from 26:10.']);
  assert.deepEqual(said(failing({ from: 1500, sec: 4 })), FORMAT, 'four seconds in: it never got going');
  assert.deepEqual(said(failing({ from: 1500, sec: 4, jump: 600 })), FORMAT, 'a jump along the film is not picture shown');
  assert.deepEqual(said(failing({ from: 0, sec: 9 })), FORMAT);
  assert.equal(said(failing({ from: 0, sec: 10 }))[0], 'The film stopped');
});

// Seen on the LG (2026-12-31): the screen said "The film stopped" and then no place at all. A player that loses its
// film goes back to nothing first (no data, clock at 0, and it says so with a `timeupdate`) and only then reports the
// error, so the place kept "apart from the player" was overwritten with 0 a moment before it was needed.
test('a player that empties itself before it reports the error does not take the place with it', () => {
  const t = tv(); film(t);
  const at = (x) => { t.v.currentTime = x; t.v.L.timeupdate.forEach((f) => f({})); };
  t.v.readyState = 4; at(0); at(1500); for (let i = 1; i <= 70; i++) at(1500 + i);
  t.v.readyState = 0; at(0);                                   // emptied: nothing loaded, the clock back at 0
  t.v.error = { code: 4, message: 'MEDIA_ELEMENT_ERROR: Format error' }; t.v.L.error.forEach((f) => f({}));
  assert.deepEqual(said(t), ['The film stopped', 'Something went wrong part of the way in.\nGo back to carry on from 26:10.']);
});

test('"Spritz stopped" keeps its words: the film was fine', () => {
  const t = tv(); film(t); t.run('macLinked = false');
  t.v.error = { code: 4, message: 'MEDIA_ELEMENT_ERROR: Format error' }; t.v.L.error.forEach((f) => f({}));
  assert.deepEqual(said(t), ['Spritz stopped', 'Spritz on your Mac stopped. Play it again from Spritz.']);
});

test('it stands where the home screen\'s words stand, with the home screen\'s mark', () => {
  assert.match(html, /<div id="fail" hidden role="alertdialog" aria-labelledby="fail-title"><div class="k"><span class="sign" aria-hidden="true">!<\/span><span id="fail-eyebrow">/);
  assert.equal(prop('#fail', 'position'), 'absolute'); assert.equal(prop('#fail', 'inset'), '0');
  assert.equal(prop('#fail', 'justify-content'), 'flex-end', 'the words are set from the bottom up, as on home');
  assert.equal(prop('#fail', 'padding'), '0 var(--safe) ' + prop('#carry', 'bottom'), 'the buttons end where the home screen\'s end');
  assert.equal(prop('#fail-title', 'font'), prop('#carry .n', 'font'));
  assert.equal(prop('#fail .k', 'height'), prop('#carry .k', 'height'));
  assert.equal(prop('#fail .k', 'gap'), prop('#carry .k', 'gap'));
  assert.equal(prop('#fail .btnrow', 'margin-top'), '36px');
});

test('under the home picture\'s shade, with words as wide and as white as over the home picture', () => {
  assert.equal(prop('#fail', 'background'), prop('#still-shade', 'background'));
  const words = '#fail .k, #fail-title, #fail .lede, #fail .errcode';
  assert.equal(prop(words, 'max-width'), prop('#still.on ~ #carry .k, #still.on ~ #carry .n, #still.on ~ #carry .w', 'max-width'));
  assert.equal(prop(words, 'color'), 'var(--ink)');
  assert.equal(prop('.errcode.plain', 'white-space'), 'pre-line', 'the two lines are two lines');
});

test('a long file name takes up to three lines, within that width', () => {
  assert.match(rule('#fail-title'), /-webkit-line-clamp: 3;[^}]*overflow: hidden;[^}]*overflow-wrap: anywhere;/);
  assert.doesNotMatch(css, /#fail\.wide/, 'the 1500 px column went with the old layout');
  const t = failing(); t.run("showFailure('The.Show.Name.US.2019.S01E03.Nobody.Comes.Back.1080p.WEB-DL.x264.mkv', 'x', { eyebrow: 'Didn’t start' })");
  assert.match(t.el('fail-title').textContent, /^The\.\u200bShow\./, 'with the soft breaks a release name needs');
});
