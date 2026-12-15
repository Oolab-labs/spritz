'use strict';
// Long file names (mockups next-ui `long-playing`, `long-loading`). The controls showed the title on one line with an
// ellipsis, so a release name lost its episode number (S01E02) before it was ever seen. Now the title gets two lines
// and the loading caption three, with soft breaks after . _ - ] ) so names wrap where a person would cut them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const B = require('../webos-receiver/name-breaks');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const Z = '​';

test('soft breaks after . _ - ] ) and nowhere else, and never at the end', () => {
  assert.equal(B.soft('A.B_C-D]E)F'), 'A.' + Z + 'B_' + Z + 'C-' + Z + 'D]' + Z + 'E)' + Z + 'F');
  assert.equal(B.soft('Show.S01E02.mkv'), 'Show.' + Z + 'S01E02.' + Z + 'mkv');
  assert.equal(B.soft('A Film (2019)'), 'A Film (2019)', 'a ")" at the end gets nothing');
  assert.equal(B.soft('Show · S01E03'), 'Show · S01E03');
  assert.equal(B.soft('a. b'), 'a. b', 'a space already breaks');
  assert.equal(B.soft(''), '');
  assert.equal(B.soft(null), '');
  assert.equal(B.soft('x'.repeat(5)), 'xxxxx');
});

test('the title gets two lines and the loading caption three, text only', () => {
  assert.match(html, /<script src="name-breaks\.js"><\/script>/);
  assert.match(html, /#title \{[^}]*-webkit-line-clamp: 2;[^}]*\}/);
  assert.doesNotMatch(html.match(/#title \{[^}]*\}/)[0], /white-space: nowrap/);
  assert.match(html, /#loading-line \{[^}]*max-width: 1200px;[^}]*-webkit-line-clamp: 3;[^}]*\}/);
  const G = "(typeof SpritzNameBreaks === 'undefined' ? (media.title || '') : SpritzNameBreaks.soft(media.title || ''))";
  assert.ok(html.includes("el('title').textContent = " + G + ';'));
  assert.ok(html.includes("el('loading-line').textContent = SpritzNotices.loadingLine({ started: startSawPlaying, title: " + G.slice(1, -1) + ', audio: switchingAudio });'));
});
