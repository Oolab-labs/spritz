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

// Since the minimal picker (2026-12-21) the tags are read into the row's name ("English [CC]", "English (Forced)")
// and what else a title says joins the name too; the detail is only Subtitle timing's value and a track's state.
test('forced and SDH are recognised, and read into the name rather than the detail', () => {
  assert.deepEqual(M.tags({ title: 'English Forced' }), ['FORCED']);
  assert.deepEqual(M.tags({ title: 'English SDH' }), ['SDH']);
  assert.deepEqual(M.tags({ title: 'English (CC)' }), ['SDH']);
  assert.deepEqual(M.tags({ title: 'Signs & Songs' }), []);
  assert.deepEqual(M.tags({ title: '', forced: true, sdh: true }), ['FORCED', 'SDH']);
  assert.deepEqual(M.tags({ id: 'off', title: 'Off' }), []);
  const subs = [{ id: 's1', lang: 'en', title: 'English SDH' }, { id: 's2', lang: 'en', title: 'English Forced' },
    { id: 's3', lang: 'ja', title: 'Signs & Songs' }, { id: 's4', lang: 'en', title: 'Commentary SDH' }];
  const m = M.open('subtitle', subs);
  assert.deepEqual(m.items.slice(1).map((t, i) => [t.id, M.name(m, i + 1)]),
    [['s4', 'English (Commentary) [CC]'], ['s2', 'English (Forced)'], ['s1', 'English [CC]'], ['s3', 'Japanese (Signs & Songs)']]);
  for (const t of subs) assert.equal(M.detail(t), '');
});

test('the panel: names from track-menu.js, white tick, opens in Subtitles', () => {
  const f = html.slice(html.indexOf('function paintTrackMenu('), html.indexOf('function placeCardList('));
  assert.match(f, /SpritzTrackMenu\.name\(menu, index\)/);
  assert.doesNotMatch(f, /track-tag/, 'no boxed tags');
  assert.match(html, /\.card \.check \{ flex: none; width: 44px; text-align: center; \}/, 'no colour of its own: white, or black on the white row');
  assert.match(html, /el\('tracks-choice'\)\.onclick = function \(\) \{ openTrackMenu\('subtitle'\); \};/);
});
