'use strict';

// A torrent film started partway through on a Spritz Receiver played its sound about half a second EARLY when the
// sound had to be converted (Dolby, DTS: anything the TV is not sent as it is).
//
// The picture is copied, so it starts on the keyframe before the place. ffmpeg is told to seek half a second past
// that keyframe (castSeekArgs: nearer, and it lands on the keyframe before). A copied sound track starts with the
// picture, but a converted one was cut to the seek point exactly, half a second later. The fMP4 segments say so only
// in an edit list ("the sound track begins 0.476 s in"), both tracks' own timestamps starting at zero, and an LG TV
// does not read edit lists: it played the first sound with the first picture. Seen on an LG 55NANO80T6A on 2026-12-30
// with a film that flashes and beeps at the same instant: from 0:00 in step, resumed at 1:40 the beep came first.
//
// Now ffmpeg is told not to cut the converted sound (-noaccurate_seek), so it too starts at the keyframe.
//
// Real ffmpeg, a real HTTP source on a torrent-shaped URL, the real lanserver.

const os = require('os');
const fs = require('fs');
const path = require('path');
// TEMP as well: Windows reads that one, and the LAN server makes the stream under os.tmpdir().
process.env.TMPDIR = process.env.TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-torsound-'));

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { execFileSync } = require('child_process');
const createLanServer = require('../src/main/lanserver');
const { defaultProfile } = require('../src/main/device-profile');

const { tool } = require('./helpers/ffmpeg');
const FFMPEG = tool('ffmpeg'), FFPROBE = tool('ffprobe');
const SKIP = !FFMPEG || !FFPROBE ? 'ffmpeg not installed' : !hasPrivateLan() ? 'no private LAN address' : false;

function hasPrivateLan() {
  return Object.values(os.networkInterfaces()).flat().some((n) => n && n.family === 'IPv4' && !n.internal &&
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address));
}

const DURATION = 60, GOP_SEC = 2, RESUME_AT = 50.4;
function filmFixture(dir, audioCodec) {
  const out = path.join(dir, 'film.mkv');
  execFileSync(FFMPEG, ['-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `testsrc=size=160x90:rate=25:duration=${DURATION}`,
    '-f', 'lavfi', '-i', `sine=frequency=440:duration=${DURATION}`,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', String(25 * GOP_SEC), '-keyint_min', String(25 * GOP_SEC),
    '-sc_threshold', '0', '-c:a', audioCodec, '-shortest', out]);
  return out;
}

// Serves the file with Range support, the way the WebTorrent HTTP server does.
function torrentLikeServer(file) {
  const size = fs.statSync(file).size;
  const server = http.createServer((req, res) => {
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    const start = m ? Number(m[1]) : 0, end = m && m[2] ? Number(m[2]) : size - 1;
    res.writeHead(m ? 206 : 200, { 'Content-Type': 'video/x-matroska', 'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1, ...(m ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) });
    fs.createReadStream(file, { start, end }).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function prepare(lan, input, startSec) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ url: null, timedOut: true }), 45000);
    lan.serveHls(input, (url, subtitles, metadata) => { clearTimeout(timer); resolve({ url, subtitles, metadata }); }, {
      caps: defaultProfile(), sourceSelectedAudio: true, sideloadSubs: true, receiverSubtitles: true,
      receiverStartSec: () => startSec, receiverSourceWaiting: () => false,
    });
  });
}

// The start of the stream as the TV gets it: where each track begins by the file's own account, edit list and all.
// A sound track that "begins" later than the picture is one whose first sound a TV that ignores edit lists plays early.
function trackStarts(dir) {
  const out = execFileSync(FFPROBE, ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,start_time', '-of', 'csv=p=0',
    'concat:' + path.join(dir, 'init.mp4') + '|' + path.join(dir, 'seg00000.m4s')]).toString();
  const tracks = {};
  for (const line of out.trim().split('\n')) {
    const [codec, type, start] = line.trim().split(',');
    tracks[type] = { codec, start: Number(start) };
  }
  return tracks;
}

async function resumedStream(t, audioCodec) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-torsound-src-'));
  const film = filmFixture(work, audioCodec);
  const server = await torrentLikeServer(film);
  const lan = createLanServer({});
  t.after(() => { try { lan.teardown(); } catch (e) {} server.close(); });
  const input = `http://127.0.0.1:${server.address().port}/webtorrent/0123456789abcdef0123456789abcdef01234567/film.mkv`;
  const { url, metadata, timedOut } = await prepare(lan, input, RESUME_AT);
  assert.ok(!timedOut && url, 'the preparation was never announced');
  assert.equal(metadata.timelineOrigin, 50, 'the stream starts at the keyframe before the place');
  const root = path.join(os.tmpdir(), 'spritz', 'hls');
  const first = fs.readdirSync(root, { recursive: true }).filter((f) => f.endsWith('seg00000.m4s'))
    .map((f) => path.dirname(path.join(root, f))).pop();
  assert.ok(first, 'no first segment on disk');
  return trackStarts(first);
}

test('sound that is converted starts with the picture when a torrent film is resumed on the receiver', { skip: SKIP, timeout: 60000 }, async (t) => {
  const { video, audio } = await resumedStream(t, 'flac');
  assert.equal(audio.codec, 'aac', 'this is the case where the sound is converted');
  assert.ok(Math.abs(audio.start - video.start) < 0.1,
    `the sound begins ${(audio.start - video.start).toFixed(3)} s after the picture: an LG TV plays it that much early`);
});

test('sound that is sent as it is starts with the picture too', { skip: SKIP, timeout: 60000 }, async (t) => {
  const { video, audio } = await resumedStream(t, 'aac');
  assert.equal(audio.codec, 'aac');
  assert.ok(Math.abs(audio.start - video.start) < 0.1, `the sound begins ${(audio.start - video.start).toFixed(3)} s after the picture`);
});
