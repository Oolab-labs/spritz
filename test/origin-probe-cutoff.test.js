'use strict';
const test = require('node:test');
const assert = require('node:assert');
const lan = require('../src/main/lanserver');

// Cast audit 2026-12-14 (LG webOS, torrent at 1 MB/s, test films with a keyframe every 2 s): every Google
// Cast resume or seek on a torrent started 10-25 s early, 15 s after it was asked for —
//   "stream origin 516s for a start at 540.02s", "36s for a start at 60s".
// The keyframe probe reads a 30 s window ending at the start point and is killed after 15 s. Over a slow
// torrent it never got to the start point, and the last keyframe it HAD read was taken as the origin.
// The receiver's torrent resume (PR #188) uses the same probe: "origin 514s for a torrent resume at 540s".

// What a probe killed part-way through its window prints: keyframes every 2 s from 510 to 516, then nothing.
const CUT_OFF = ['510.000000,K__', '510.040000,___', '512.000000,K__', '514.000000,K__', '516.000000,K__', '516.040000,___'].join('\n');
// The same probe allowed to finish: it reaches the start point (540) and a little past it.
const COMPLETE = CUT_OFF + '\n' + ['538.000000,K__', '539.960000,___', '540.000000,K__', '540.040000,___', '540.960000,___'].join('\n');

test('a probe cut off before the start point gives no origin, so the caller falls back to the second', () => {
  assert.strictEqual(lan.originFromProbe(CUT_OFF, 540.02), null,
    'a keyframe 24 s early is not the stream\'s start — floor(start) is wrong by under one GOP, 516 by twelve');
});

test('a probe that reached the start point gives the keyframe at or before it', () => {
  assert.strictEqual(lan.originFromProbe(COMPLETE, 540.02), 540);
  assert.strictEqual(lan.originFromProbe(COMPLETE, 539.5), 538);
});

test('nothing read, nothing known', () => {
  assert.strictEqual(lan.originFromProbe('', 60), null);
  assert.strictEqual(lan.originFromProbe(null, 60), null);
});

test('over the network the probe reads a short window, so a slow torrent can finish it', () => {
  // 30 s of a 6 Mb/s film is ~22 MB: 22 s at 1 MB/s, past the 15 s kill. 12 s is ~9 MB.
  for (const input of ['http://127.0.0.1:5/webtorrent/abc/film.mkv', 'https://example.org/film.mkv']) {
    const a = lan.keyframeProbeArgs(input, 540);
    const [from, to] = a[a.indexOf('-read_intervals') + 1].split('%').map(Number);
    assert.ok(from >= 528 && from < 540, input + ': window starts within 12 s of the target (got ' + from + ')');
    assert.ok(to > 540, 'and still reaches past it');
  }
  const local = lan.keyframeProbeArgs('/f.mkv', 540);
  const [lf] = local[local.indexOf('-read_intervals') + 1].split('%').map(Number);
  assert.strictEqual(lf, 510, 'a local file keeps the wide window: reading it is free');
});
