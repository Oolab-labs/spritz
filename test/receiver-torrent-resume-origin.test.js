'use strict';

// Resuming a TORRENT film on a Spritz Receiver late in its runtime never reached the TV.
//
// serveHls always started its producer at 0:00 and announced the stream only once the playlist
// covered the viewer's position. For a local file that is a fast disk remux. For a torrent it is
// bounded by the download: on 2026-12-12 a 4K torrent resumed at 1:43:31 had produced about 72 s
// of film when playToReceiver's 60 s deadline cancelled it ("never announced"), and nothing was
// ever sent to the TV.
//
// A torrent preparation for a receiver now starts at the keyframe at or before the resume position
// and announces that keyframe as timelineOrigin. The TV already maps its clock and its subtitle cues
// through timelineOrigin (webos-receiver/index.html filmTime / shiftSubtitleCues).
//
// Real ffmpeg, a real HTTP source on a torrent-shaped URL, the real lanserver.

const os = require('os');
const fs = require('fs');
const path = require('path');
process.env.TMPDIR = process.env.TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-torresume-'));

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { execFileSync } = require('child_process');
const createLanServer = require('../src/main/lanserver');
const { defaultProfile } = require('../src/main/device-profile');

const { tool } = require('./helpers/ffmpeg'); // where this computer keeps one, if it has one
const FFMPEG = tool('ffmpeg');
const SKIP = !FFMPEG ? 'ffmpeg not installed' : !hasPrivateLan() ? 'no private LAN address' : false;

function hasPrivateLan() {
  return Object.values(os.networkInterfaces()).flat().some((n) => n && n.family === 'IPv4' && !n.internal &&
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address));
}

const DURATION = 60, GOP_SEC = 2;
function filmFixture(dir) {
  const out = path.join(dir, 'film.mkv');
  execFileSync(FFMPEG, ['-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `testsrc=size=160x90:rate=25:duration=${DURATION}`,
    '-f', 'lavfi', '-i', `sine=frequency=440:duration=${DURATION}`,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', String(25 * GOP_SEC), '-keyint_min', String(25 * GOP_SEC),
    '-sc_threshold', '0', '-c:a', 'aac', '-shortest', out]);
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

test('a late torrent resume on the receiver starts at the keyframe before the position', { skip: SKIP, timeout: 60000 }, async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-torresume-src-'));
  const film = filmFixture(work);
  const server = await torrentLikeServer(film);
  const lan = createLanServer({});
  try {
    const input = `http://127.0.0.1:${server.address().port}/webtorrent/0123456789abcdef0123456789abcdef01234567/film.mkv`;
    const resumeAt = 50.4;
    const { url, metadata, timedOut } = await prepare(lan, input, resumeAt);
    assert.ok(!timedOut && url, 'the preparation was never announced');
    assert.ok(metadata && Number.isFinite(metadata.timelineOrigin), 'no timelineOrigin announced');
    assert.ok(metadata.timelineOrigin <= resumeAt, `origin ${metadata.timelineOrigin}s is after the resume position`);
    assert.ok(metadata.timelineOrigin > resumeAt - GOP_SEC - 0.5,
      `the producer started at ${metadata.timelineOrigin}s, not at the keyframe before ${resumeAt}s`);
    assert.equal(Math.round(metadata.sourceDuration), DURATION, 'sourceDuration is the whole film');
    // The stream is the film from the origin on, not from 0:00.
    const playlist = await new Promise((resolve, reject) => http.get(url.replace(/^http:\/\/[^/]+/, 'http://127.0.0.1:' + new URL(url).port), (res) => {
      let body = ''; res.on('data', (c) => { body += c; }); res.on('end', () => resolve(body));
    }).on('error', reject));
    assert.ok(/#EXTINF/.test(playlist), 'the announced playlist has no segments');
    // The stream's first picture is the film's picture AT the origin. A copy that landed one keyframe
    // early would start GOP_SEC sooner, and every position and subtitle on the TV would be that wrong.
    const root = path.join(os.tmpdir(), 'spritz', 'hls');
    const first = fs.readdirSync(root, { recursive: true }).filter((f) => f.endsWith('seg00000.m4s'))
      .map((f) => path.dirname(path.join(root, f)))[0];
    assert.ok(first, 'no first segment on disk');
    const frameMd5 = (args) => execFileSync(FFMPEG, ['-loglevel', 'error', ...args, '-map', '0:v:0', '-frames:v', '1', '-f', 'md5', '-'])
      .toString().trim();
    const streamStart = frameMd5(['-i', 'concat:' + path.join(first, 'init.mp4') + '|' + path.join(first, 'seg00000.m4s')]);
    const filmAtOrigin = frameMd5(['-i', film, '-ss', String(metadata.timelineOrigin)]);
    assert.equal(streamStart, filmAtOrigin, `the stream does not start on the film's ${metadata.timelineOrigin}s picture`);
  } finally {
    try { lan.teardown(); } catch (e) {}
    server.close();
  }
});

test('a local-file resume on the receiver still prepares from 0:00', { skip: SKIP, timeout: 60000 }, async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-torresume-local-'));
  const file = filmFixture(work);
  const lan = createLanServer({});
  try {
    const { url, metadata, timedOut } = await prepare(lan, file, 50.4);
    assert.ok(!timedOut && url, 'the preparation was never announced');
    assert.equal(metadata.timelineOrigin, 0);
  } finally {
    try { lan.teardown(); } catch (e) {}
  }
});
