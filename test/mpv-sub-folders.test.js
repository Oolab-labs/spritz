'use strict';
// Releases ship their subtitles in a Subs or Subtitles folder beside the film, and mpv is told to look there
// ('sub-file-paths'). That option is a list of folders, and mpv separates a list of paths with ":" on the Mac
// and ";" on Windows (its OPT_PATHLIST options). Given the Mac's string, mpv on Windows looked in one folder
// called "Subs:subs:Subtitles:subtitles", which no release has, and said nothing.
// The whole app runs (helpers/mac-app.js); mpv is the stand-in that records what it is told.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macApp } = require('./helpers/mac-app');

test('the Mac: the four folder names, colon-separated, exactly as before', async (t) => {
  const m = await macApp(); t.after(m.end);
  assert.equal(m.mpvSet['sub-file-paths'], 'Subs:subs:Subtitles:subtitles');
  assert.deepEqual([m.mpvSet['sub-auto'], m.mpvSet['audio-file-auto']], ['fuzzy', 'fuzzy']);
});

test('Windows: semicolons, and each folder once (its file names ignore case)', async (t) => {
  const m = await macApp({ platform: 'win32', airplay: false }); t.after(m.end);
  assert.equal(m.mpvSet['sub-file-paths'], 'Subs;Subtitles');
  assert.ok(!m.mpvSet['sub-file-paths'].includes(':'), 'a colon there is part of a folder\'s name');
  assert.deepEqual([m.mpvSet['sub-auto'], m.mpvSet['audio-file-auto']], ['fuzzy', 'fuzzy']);
});
