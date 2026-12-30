'use strict';
// The times of a subtitle file, moved onto a stream that starts partway through the film (src/main/vtt-rebase.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { rebaseVtt } = require('../src/main/vtt-rebase');

const VTT = ['WEBVTT', '', '00:03.000 --> 00:04.500', 'ended before', '', '01:39.000 --> 01:40.500 line:90%', 'showing at the start',
  '', 'NOTE a note stays', '', '7', '01:42.000 --> 01:43.500', 'two lines', 'of text', '', '01:00:03.000 --> 01:00:04.500', 'past an hour', ''].join('\n');

test('lines are moved back by the origin; one that ended is left out, one that is showing starts at zero', () => {
  assert.equal(rebaseVtt(VTT, 100), ['WEBVTT', '', '00:00:00.000 --> 00:00:00.500 line:90%', 'showing at the start', '', 'NOTE a note stays',
    '', '7', '00:00:02.000 --> 00:00:03.500', 'two lines', 'of text', '', '00:58:23.000 --> 00:58:24.500', 'past an hour', ''].join('\n'));
});

test('an origin of zero, or none, changes nothing', () => {
  for (const origin of [0, null, undefined, NaN, -5]) assert.equal(rebaseVtt(VTT, origin), VTT, String(origin));
});

test('Windows line ends and a fraction of a second in the origin', () => {
  assert.equal(rebaseVtt('WEBVTT\r\n\r\n00:10.000 --> 00:11.000\r\nhello\r\n', 2.0004), 'WEBVTT\n\n00:00:08.000 --> 00:00:09.000\nhello\n');
  assert.equal(rebaseVtt('WEBVTT\n\n00:10.000 --> 00:11.000\nhello\n', 98.75), 'WEBVTT\n');
});
