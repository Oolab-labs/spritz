'use strict';
// rc.19 hardware pass (2026-12-09): an HLS film sent to the Spritz TV app started at the live edge (25 s for a
// 3.87 s request) and sat ~5 s under the cover, because the LG reports no usable seek range for an open EVENT
// playlist until its first reload and ignores seeks until then. The film's transcode had long finished, but
// the TV app's playlist URL carries spritzStart, and that skipped the serve-time finishing the AirPlay path
// gets. Served as VOD + ENDLIST, the same playlist started at 3.9 s in 0.85 s on the LG, duration 45.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { servedPlaylist } = require('../src/main/receiver-hls-finalize');

const open = ['#EXTM3U', '#EXT-X-VERSION:7', '#EXT-X-TARGETDURATION:5', '#EXT-X-MEDIA-SEQUENCE:0', '#EXT-X-PLAYLIST-TYPE:EVENT',
  '#EXT-X-MAP:URI="init.mp4"', ...[0, 1, 2].flatMap((i) => ['#EXTINF:5.000000,', 'seg0000' + i + '.m4s']), ''].join('\n');
const done = { duration: 15, code: 0, signal: null };

test('a finished playlist asked for with a start is served VOD, finished, with the start hint', () => {
  const out = servedPlaylist(open, done, 3.87);
  assert.match(out, /^#EXT-X-PLAYLIST-TYPE:VOD$/m);
  assert.match(out, /#EXT-X-ENDLIST\s*$/);
  assert.match(out, /^#EXT-X-START:TIME-OFFSET=3.87,PRECISE=YES$/m);
  assert.ok(out.includes('seg00002.m4s'), 'every segment survives');
});

test('a finished playlist without a start is served VOD as before', () => {
  const out = servedPlaylist(open, done, NaN);
  assert.match(out, /^#EXT-X-PLAYLIST-TYPE:VOD$/m);
  assert.doesNotMatch(out, /EXT-X-START/);
});

test('a playlist still growing stays an open EVENT, with the start hint when asked', () => {
  const out = servedPlaylist(open, null, 3.87);
  assert.match(out, /^#EXT-X-PLAYLIST-TYPE:EVENT$/m);
  assert.doesNotMatch(out, /ENDLIST/);
  assert.match(out, /EXT-X-START:TIME-OFFSET=3.87/);
  assert.equal(servedPlaylist(open, { duration: 15, code: 1, signal: null }, 3.87).includes('ENDLIST'), false, 'failed producer');
  assert.equal(servedPlaylist(open, { duration: 40, code: 0, signal: null }, 3.87).includes('ENDLIST'), false, 'segments short of the film');
});

test('nothing to change means the file is served as written', () => {
  assert.equal(servedPlaylist(open, null, NaN), null);
});

test('lanserver serves media playlists through servedPlaylist', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/main/lanserver.js'), 'utf8');
  assert.match(src, /servedPlaylist\(/);
  assert.doesNotMatch(src, /hlsFinish\.token === token[^\n]*!\(Number\.isFinite\(start\)/, 'the start parameter no longer bypasses finishing');
});
