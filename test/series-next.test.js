'use strict';
// Folder auto-advance must only continue a series. It used to take whatever video sorted next in the
// folder, so a film in ~/Downloads rolled straight into an unrelated download.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { nextInSeries } = require('../src/main/series-next');

const cases = [
  ['the next episode, not an unrelated file that sorts between',
    ['Show.S01E02.1080p.mkv', 'Show.S01E03.1080p.mkv', 'Show.S01E02.1080p.srt', 'Shrek.2001.mkv'], 'Show.S01E02.1080p.mkv', 'Show.S01E03.1080p.mkv'],
  ['episode titles and release tags may differ',
    ['Show.S01E02.Pilot.720p-AAA.mkv', 'Show.S01E03.The.Long.Night.1080p-BBB.mkv'], 'Show.S01E02.Pilot.720p-AAA.mkv', 'Show.S01E03.The.Long.Night.1080p-BBB.mkv'],
  ['season rollover picks the lowest following episode',
    ['Show S01E10.mkv', 'Show S02E02.mkv', 'Show S02E01.mkv', 'Show S01E09.mkv'], 'Show S01E10.mkv', 'Show S02E01.mkv'],
  ['case and separators do not split a series',
    ['show s01e02.mkv', 'Show.S01E03.mkv'], 'show s01e02.mkv', 'Show.S01E03.mkv'],
  ['1x05 style', ['Show - 1x05.avi', 'Show - 1x06.avi', 'Other - 1x06.avi'], 'Show - 1x05.avi', 'Show - 1x06.avi'],
  ['a gap in numbering still continues', ['Lecture 01.mp4', 'Lecture 03.mp4', 'Notes.mp4'], 'Lecture 01.mp4', 'Lecture 03.mp4'],
  ['a film next to other films is not a series', ['Holiday Film.mkv', 'Zoo Movie.mkv'], 'Holiday Film.mkv', null],
  ['another show is not the next episode', ['Show.S01E03.mkv', 'Another.Show.S01E04.mkv'], 'Show.S01E03.mkv', null],
  ['the last episode has no next', ['Show.S01E01.mkv', 'Show.S01E02.mkv'], 'Show.S01E02.mkv', null],
  ['an earlier episode is never "next"', ['Show.S01E01.mkv', 'Show.S01E02.mkv'], 'Show.S01E02.mkv', null],
  ['a year in the name is not an episode number', ['Film (2019).mkv', 'Film (2020).mkv'], 'Film (2019).mkv', null],
];
for (const [name, files, current, expected] of cases) {
  test(name, () => assert.equal(nextInSeries(files, current), expected));
}
