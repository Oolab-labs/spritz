'use strict';
// Which subtitle a film sent to a Spritz Receiver starts with, from the show's saved language (fix 2026-12-17).
// Before this, a new film on the TV always started with subtitles off, whatever was saved for the show.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/main/receiver-sub-language');

const subs = [
  { id: 'source-subtitle-0', lang: 'eng', name: 'English' },
  { id: 'source-subtitle-1', lang: 'eng', name: 'English SDH' },
  { id: 'source-subtitle-2', lang: 'SPA', name: 'Spanish' },
  { id: 'external-subtitle-abc', lang: null, name: 'film.srt' }
];

test('the first track in the saved language is chosen, case-insensitively', () => {
  assert.equal(L.pick(subs, 'eng'), 'source-subtitle-0');
  assert.equal(L.pick(subs, 'spa'), 'source-subtitle-2');
  assert.equal(L.pick(subs, 'SPA'), 'source-subtitle-2');
});
test('a saved Off starts the film with subtitles off', () => {
  assert.equal(L.pick(subs, 'off'), 'off');
});
test('no saved language, or a language the film lacks, leaves the choice to the TV as before', () => {
  assert.equal(L.pick(subs, undefined), undefined);
  assert.equal(L.pick(subs, ''), undefined);
  assert.equal(L.pick(subs, 'jpn'), undefined);
  assert.equal(L.pick(undefined, 'eng'), undefined);
  assert.equal(L.pick(subs, 42), undefined);
});
test('a track id gives back its language: lower case, Off as off, unknown as null', () => {
  assert.equal(L.langOf(subs, 'source-subtitle-2'), 'spa');
  assert.equal(L.langOf(subs, 'off'), 'off');
  assert.equal(L.langOf(subs, 'external-subtitle-abc'), null);
  assert.equal(L.langOf(subs, 'source-subtitle-9'), null);
  assert.equal(L.langOf(undefined, 'source-subtitle-0'), null);
});
