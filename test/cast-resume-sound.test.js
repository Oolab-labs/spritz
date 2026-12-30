'use strict';

// Over Google Cast, a film started anywhere but 0:00 played its sound about half a second EARLY when the picture was
// copied and the sound converted (DTS, FLAC: anything the TV is not sent as it is), until the next load.
//
// It is the fault test/receiver-torrent-resume-sound.test.js describes, in the other place a stream is cut from the
// middle: the Chromecast pipe (mkvArgs). The copied picture starts on the keyframe; ffmpeg is told to seek half a second
// past it (castSeekArgs) and cut the converted sound to that point exactly. The fragmented MP4 says so only in an
// edit list, both tracks' own timestamps starting at zero, and the LG's Google Cast receiver does not read edit lists.
// Seen on an LG 55NANO80T6A on 2026-12-30 with a film that flashes and beeps at the same instant, DTS sound, started
// at 1:40 over Google Cast: the beep came first. (With AC3 sound, which that TV is sent unchanged, it did not.)
//
// Now the converted sound is not cut (-noaccurate_seek), so it starts at the keyframe with the picture.
//
// mkvArgs is cut out of lanserver.js as test/ffmpeg-args-windows.test.js does, and its arguments are run by real ffmpeg.

const os = require('os');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const lan = require('../src/main/lanserver');
const { planPlayback } = require('../src/main/playback-planner');

const { tool } = require('./helpers/ffmpeg');
const FFMPEG = tool('ffmpeg'), FFPROBE = tool('ffprobe');
const SKIP = !FFMPEG || !FFPROBE ? 'ffmpeg not installed' : false;

const source = fs.readFileSync(path.join(__dirname, '../src/main/lanserver.js'), 'utf8');
const between = (start, end) => {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a, 'source markers moved: ' + start);
  return source.slice(a, b);
};
function mkvArgs(...call) {
  const ctx = { planPlayback, canTonemap: () => false, castSeekArgs: lan.castSeekArgs, HTTP_READ_TIMEOUT_US: 120000000,
    CAST_HYGIENE: lan.CAST_HYGIENE, MKV_MUXFLAGS: lan.CAST_PIPE_MUXFLAGS, MKV_CONTAINER: 'mp4', DOVI_STRIP: ['-bsf:v', 'filter_units=remove_types=62|63'] };
  vm.createContext(ctx);
  vm.runInContext(between('  function mkvArgs(', '  // The film time at which this stream\'s clock reads zero') + '\nthis.mkvArgs = mkvArgs;', ctx);
  return Array.from(ctx.mkvArgs(...call));
}

const DURATION = 60, GOP_SEC = 2, ORIGIN = 50; // a keyframe every 2 s, so 50 s is one: what resolveOrigin hands mkvArgs
function filmFixture(dir, audioCodec) {
  const out = path.join(dir, 'film.mkv');
  execFileSync(FFMPEG, ['-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `testsrc=size=160x90:rate=25:duration=${DURATION}`,
    '-f', 'lavfi', '-i', `sine=frequency=440:duration=${DURATION}`,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', String(25 * GOP_SEC), '-keyint_min', String(25 * GOP_SEC),
    '-sc_threshold', '0', '-c:a', audioCodec, '-shortest', out]);
  return out;
}

// Where each track begins by the file's own account, edit list and all. A sound track that "begins" later than the
// picture is one whose first sound a TV that ignores edit lists plays early.
function castStreamStarts(audioCodec) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-castsound-'));
  const film = filmFixture(work, audioCodec), out = path.join(work, 'cast.mp4');
  const info = { vcodec: 'h264', width: 160, height: 90, hdr: false, fps: 25, dur: DURATION, subs: [],
    audio: [{ idx: 0, lang: 'eng', name: 'ENG', codec: audioCodec, channels: 1 }] };
  const args = mkvArgs(film, info, null, 0, ORIGIN, null, false);
  assert.equal(args[args.indexOf('-c:v') + 1], 'copy', 'this is the case where the picture is copied');
  assert.equal(args[args.length - 1], 'pipe:1');
  execFileSync(FFMPEG, [...args.slice(0, -1), '-y', out], { stdio: ['ignore', 'ignore', 'ignore'] });
  const probe = execFileSync(FFPROBE, ['-v', 'error', '-show_entries', 'stream=codec_type,start_time', '-of', 'csv=p=0', out]).toString();
  const tracks = { soundArgs: args[args.indexOf('-c:a') + 1] };
  for (const line of probe.trim().split('\n')) { const [type, start] = line.trim().split(','); tracks[type] = Number(start); }
  fs.rmSync(work, { recursive: true, force: true });
  return tracks;
}

test('over Google Cast, sound that is converted starts with the picture when a film starts partway through', { skip: SKIP, timeout: 60000 }, () => {
  const { video, audio, soundArgs } = castStreamStarts('flac');
  assert.equal(soundArgs, 'aac', 'this is the case where the sound is converted');
  assert.ok(Math.abs(audio - video) < 0.1,
    `the sound begins ${(audio - video).toFixed(3)} s after the picture: the LG's Google Cast plays it that much early`);
});

test('over Google Cast, sound that is sent as it is starts with the picture too', { skip: SKIP, timeout: 60000 }, () => {
  const { video, audio, soundArgs } = castStreamStarts('aac');
  assert.equal(soundArgs, 'copy');
  assert.ok(Math.abs(audio - video) < 0.1, `the sound begins ${(audio - video).toFixed(3)} s after the picture`);
});
