'use strict';
// "Can't play" with a long file name (mockups next-ui `long-error`, `ptr-error`). The title was the plain h1, so a long
// name ran off the screen; the only way out was a hint, "Press Back for home", with nothing to point at. Now a long
// name takes up to three lines (60 px then, the title size since 2026-12-22) on a 1500 px column, a playback error says what to do, and Back is a button
// (focused), which OK, Back and the pointer all reach.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

test('markup: lede, Back button, no hint', () => {
  assert.match(html, /<h1 id="fail-title"><\/h1><p class="lede" id="fail-lede" hidden><\/p><div class="errcode" id="fail-code"><\/div><div class="btnrow"><button id="fail-again" type="button" hidden>Try again<\/button><button id="fail-back" type="button">Back<\/button><\/div><\/div>/);
  assert.doesNotMatch(html, /Press Back for home/);
  // In the home layout (tv-cantplay-home-layout.test.js) every name has its three lines, in the home screen's width.
  assert.match(html, /#fail-title \{[^}]*-webkit-line-clamp: 3;[^}]*overflow: hidden;[^}]*\}/);
  assert.doesNotMatch(html, /#fail\.wide|#fail-title\.fname/);
});

test('showFailure: long names, the lede only for a playback error, Back focused', () => {
  const f = html.slice(html.indexOf('function showFailure('), html.indexOf('function showPlaybackError('));
  assert.doesNotMatch(f, /el\('fail(-title)?'\)\.className/, 'no long-name class: the layout takes every name');
  assert.match(f, /el\('fail-lede'\)\.hidden = !!why;/);
  assert.match(f, /This TV stopped with an error\. Choose the file again in Spritz, or play it on the Mac\./);
  assert.match(f, /var first = again\.hidden \? fb : again; if \(first && typeof first\.focus === 'function'\) first\.focus\(\);/, 'on Try again when it is there (tv-try-again-tv.test.js), else on Back');
  assert.doesNotMatch(f, /innerHTML/);
});

test('the remote and the pointer reach Back', () => {
  const k = html.slice(html.indexOf('function onKey(e) {'));
  const at = k.indexOf("if (typeof failUp !== 'undefined' && failUp && !el('fail').hidden) {"), idle = k.indexOf('if (!media.id) {');
  assert.ok(at > 0 && at < idle, 'the error screen takes keys before the idle screen');
  assert.match(html, /b\.addEventListener\('click', function \(\) \{ failLeave\(\); \}\)/, 'home, taking back a Try again still waited for');
});
