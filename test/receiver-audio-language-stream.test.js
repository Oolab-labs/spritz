'use strict';
// The show's saved audio language reaches the stream made for a Spritz TV (2026-12-23). Real ffmpeg, the real lanserver,
// a short film with an English and a French track: with French saved, the track announced for the stream is the French one.
const os = require('os');
const fs = require('fs');
const path = require('path');
const TMP = process.env.TMPDIR = process.env.TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-audiolang-'));
process.on('exit', () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {} });

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const createLanServer = require('../src/main/lanserver');
const { defaultProfile } = require('../src/main/device-profile');

const { tool } = require('./helpers/ffmpeg'); // where this computer keeps one, if it has one
const FFMPEG = tool('ffmpeg');
const lanOk = Object.values(os.networkInterfaces()).flat().some((n) => n && n.family === 'IPv4' && !n.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address));
const SKIP = !FFMPEG ? 'ffmpeg not installed' : !lanOk ? 'no private LAN address' : false;

function film(dir) {
  const out = path.join(dir, 'film.mkv');
  execFileSync(FFMPEG, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=25:duration=12',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=12', '-f', 'lavfi', '-i', 'sine=frequency=880:duration=12',
    '-map', '0:v', '-map', '1:a', '-map', '2:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '50', '-c:a', 'aac',
    '-metadata:s:a:0', 'language=eng', '-metadata:s:a:1', 'language=fre', '-shortest', out]);
  return out;
}
function prepare(lan, input, more) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ timedOut: true }), 45000);
    lan.serveHls(input, (url, subtitles, metadata) => { clearTimeout(timer); resolve({ url, metadata }); },
      Object.assign({ caps: defaultProfile(), sourceSelectedAudio: true, sideloadSubs: true, receiverSubtitles: true, receiverStartSec: () => 0, receiverSourceWaiting: () => false }, more));
  });
}
const chosen = (r) => r.metadata && r.metadata.audio.filter((t) => t.selected).map((t) => t.lang);

for (const [name, more, want] of [
  ['nothing saved: the first track', {}, ['eng']],
  ['French saved: the French track', { audioLang: 'fre' }, ['fre']],
  ['French saved by the Mac\'s player, which calls it fr: the same', { audioLang: 'fr' }, ['fre']],
  ['French saved and the Mac on the first track: still French', { audioLang: 'fre', audioHint: 0 }, ['fre']],
  ['a language the film does not have: the track the Mac plays', { audioLang: 'spa', audioHint: 1 }, ['fre']]
]) {
  test(name, { skip: SKIP, timeout: 60000 }, async () => {
    const file = film(fs.mkdtempSync(path.join(TMP, 'src-'))), lan = createLanServer({});
    try {
      const r = await prepare(lan, file, more);
      assert.ok(!r.timedOut && r.url, 'the stream was never announced');
      assert.deepEqual(chosen(r), want);
    } finally { try { lan.teardown(); } catch (e) {} }
  });
}
