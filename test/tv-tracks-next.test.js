'use strict';
// Audio and subtitles on a messy file (mockup next-ui `tracks-next`). Two audio rows read "Track", "English SDH" and
// "English Forced" were plain text after the language, the tick was blue, it opened in Audio and the last subtitle rows
// fell below the screen. Now unnamed tracks are numbered, forced/SDH are tags, the tick is white, the sheet is taller
// (9 rows) and it opens in Subtitles.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const M = require('../webos-receiver/track-menu');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

test('an unnamed track gets its number', () => {
  assert.equal(M.label({ id: 'a4', lang: 'und', title: '' }, 4), 'Track 4');
  assert.equal(M.label({ id: 'a4' }), 'Track');
  assert.equal(M.label({ id: 'a1', lang: 'en', title: '' }, 1), 'English');
  assert.equal(M.label({ id: 'a2', lang: '', title: 'Director' }, 2), 'Director');
});

test('forced and SDH become tags, not words in the detail', () => {
  assert.deepEqual(M.tags({ title: 'English Forced' }), ['FORCED']);
  assert.deepEqual(M.tags({ title: 'English SDH' }), ['SDH']);
  assert.deepEqual(M.tags({ title: 'English (CC)' }), ['SDH']);
  assert.deepEqual(M.tags({ title: 'Signs & Songs' }), []);
  assert.deepEqual(M.tags({ title: '', forced: true, sdh: true }), ['FORCED', 'SDH']);
  assert.deepEqual(M.tags({ id: 'off', title: 'Off' }), []);
  assert.equal(M.detail({ id: 's1', lang: 'en', title: 'English SDH' }), '');
  assert.equal(M.detail({ id: 's2', lang: 'en', title: 'English Forced' }), '');
  assert.equal(M.detail({ id: 's3', lang: 'ja', title: 'Signs & Songs' }), 'Signs & Songs');
  assert.equal(M.detail({ id: 's4', lang: 'en', title: 'Commentary SDH' }), 'Commentary');
});

test('the sheet: numbers, tags, white tick, 9 rows, opens in Subtitles', () => {
  const f = html.slice(html.indexOf('function paintTrackColumn('), html.indexOf('function paintTrackColumn(') + 2200);
  assert.match(f, /SpritzTrackMenu\.label\(item, number\)/);
  assert.match(f, /SpritzTrackMenu\.tags\(item\)/);
  assert.match(f, /tag\.className = 'track-tag'/);
  assert.match(html, /\.sheet \.check \{[^}]*color: inherit;/);
  assert.match(html, /\.sheet \.list \{[^}]*max-height: 648px;/);
  assert.match(html, /#track-panel\.sheet \{[^}]*top: 240px;/);
  assert.match(html, /el\('tracks-choice'\)\.onclick = function \(\) \{ openTrackMenu\('subtitle'\); \};/);
});
