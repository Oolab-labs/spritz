'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { createReceiverSubtitles } = require('../src/main/receiver-subtitles');

// One subrip cue that is not valid UTF-8. ffmpeg 8.1 without -xerror skips it, keeps the rest of the
// track and exits 0, printing exactly these lines at -loglevel error. With -xerror it exits 183 at
// that cue, so a relaunch from position-15 met the same cue every time and the TV loader gave up.
const BAD_CUE_STDERR = [
  '[srt @ 0x7b66c4d500] Invalid UTF-8 in decoded subtitles text; maybe missing -sub_charenc option\n',
  '[sist#0:1/subrip @ 0x7b66c1c480] [dec:srt @ 0x7b67008280] Error decoding subtitles: Invalid data found when processing input\n'
];
const cues = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nfirst\n\n00:00:05.000 --> 00:00:06.000\nthird\n\n';

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'receiver-sub-badcue-'));
  const children = [];
  const server = createReceiverSubtitles({ input: 'http://localhost/fake', tracks: [{ id: 'source-subtitle-0', idx: 0, lang: 'eng' }],
    dir, baseUrl: 'http://localhost/hls/token/', ffmpeg: 'fake', duration: 3600, sampleMs: 5, retryMs: 0,
    spawnProcess: (binary, args) => {
      const child = new EventEmitter(); child.stderr = new EventEmitter(); child.kill = () => {};
      child.file = args[args.length - 1]; child.args = args; children.push(child); return child;
    } });
  const name = server.entries[0].url.split('/').pop();
  return { server, children, name, close: () => { server.destroy(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('one undecodable subtitle cue does not end the track or keep the run unclean', () => {
  const f = fixture();
  try {
    f.server.prepare(f.name, 'owner', 1);
    assert.ok(!f.children[0].args.includes('-xerror'), 'ffmpeg must skip a bad cue instead of stopping at it');
    fs.writeFileSync(f.children[0].file, cues);
    // Split mid-line: a chunk boundary must not turn a skipped-cue line into an unknown error.
    const all = BAD_CUE_STDERR.join('');
    f.children[0].stderr.emit('data', all.slice(0, 40)); f.children[0].stderr.emit('data', all.slice(40));
    f.children[0].emit('close', 0, null);
    const result = f.server.prepare(f.name, 'owner', 1);
    assert.equal(result.status, 'ready'); assert.equal(result.complete, true);
    assert.equal(f.server.prepare(f.name, 'owner', 3000).status, 'ready'); assert.equal(f.children.length, 1);
  } finally { f.close(); }
});

test('a skipped cue does not hide a demux error in the same run', () => {
  const f = fixture();
  try {
    f.server.prepare(f.name, 'owner', 1);
    fs.writeFileSync(f.children[0].file, cues);
    f.children[0].stderr.emit('data', BAD_CUE_STDERR.join('') + 'Error during demuxing: Input/output error\n');
    f.children[0].emit('close', 0, null);
    const result = f.server.prepare(f.name, 'owner', 1);
    assert.equal(result.status, 'ready'); assert.equal(result.complete, false);
  } finally { f.close(); }
});
