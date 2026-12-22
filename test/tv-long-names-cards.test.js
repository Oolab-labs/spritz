'use strict';
// Long names on the cards (mockups next-ui `long-upnext`, `long-stopped`). Up Next clamped a release name to two lines
// and still lost S01E03; the "You stopped here" name was one line. Now a name with an episode code gets two lines of
// its own on Up Next (the show part, then from the code on, each with its own ellipsis), and the stopped card is wider
// with two lines and soft breaks.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const B = require('../webos-receiver/name-breaks');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

test('a name with an episode code splits at the code', () => {
  assert.deepEqual(B.episodeLines('The.Show.Name.US.2019.S01E03.Nobody.Comes.Back.1080p.mkv'),
    ['The.Show.Name.US.2019.', 'S01E03.Nobody.Comes.Back.1080p.mkv']);
  assert.deepEqual(B.episodeLines('Show · S01E03'), ['Show · ', 'S01E03']);
  assert.deepEqual(B.episodeLines('S01E03.Pilot.mkv'), ['S01E03.Pilot.mkv'], 'nothing before the code: one part');
  assert.deepEqual(B.episodeLines('A Film (2019)'), ['A Film (2019)']);
  assert.deepEqual(B.episodeLines(null), ['']);
});

test('Up Next draws the parts as lines, text only', () => {
  const f = html.slice(html.indexOf('function paintUpNextName('), html.indexOf('function paintUpNextName(') + 800);
  assert.match(f, /SpritzNameBreaks\.episodeLines\(name\)/);
  assert.match(f, /document\.createElement\('span'\)/);
  assert.doesNotMatch(f, /innerHTML/);
  assert.match(html, /paintUpNextName\(v\.name\);/);
  assert.match(html, /#upnext-name\.split \{[^}]*display: block;[^}]*\}/);
  assert.match(html, /#upnext-name\.split span \{[^}]*white-space: nowrap;[^}]*text-overflow: ellipsis;[^}]*\}/);
});

test('a long name on home takes up to three lines, clear of the panel, with soft breaks', () => {
  assert.match(html, /#carry \{[^}]*width: 980px;/);
  assert.match(html, /#carry \.n \{[^}]*font: 600 var\(--t1\)\/72px[^}]*-webkit-line-clamp: 3;[^}]*\}/);
  assert.doesNotMatch(html.match(/#carry \.n \{[^}]*\}/)[0], /white-space: nowrap/);
  assert.match(html, /el\('carry-name'\)\.textContent = softName\(/); assert.match(html, /function softName\(name\) \{ return typeof SpritzNameBreaks === 'undefined' \? name : SpritzNameBreaks\.soft\(name\); \}/);
});
