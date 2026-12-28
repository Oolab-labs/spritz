'use strict';

// build/fetch-win-deps.js decides what goes into bin/ and vendor/mpv, and so into the installer. It runs on Windows;
// here it runs in a small tree of its own, told that this is Windows, with yt-dlp already in place (so no network).

const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const RECIPE = '#!/bin/bash\n';
const NAMES = ['ffmpeg.exe', 'ffprobe.exe', 'libmpv-2.dll'];

function tree(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-fetchwin-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const at = (rel) => path.join(root, ...rel.split('/'));
  const write = (rel, text) => { fs.mkdirSync(path.dirname(at(rel)), { recursive: true }); fs.writeFileSync(at(rel), text); };
  const media = (mark, recipe = RECIPE) => {
    for (const n of NAMES) write('vendor/win-media/' + n, n + mark);
    write('vendor/win-media/RECIPE', sha(recipe) + '\n');
    write('vendor/win-media/SHA256SUMS', NAMES.map((n) => sha(n + mark) + '  ' + n + '\n').join(''));
    write('vendor/win-media/licenses/media-ffmpeg.txt', 'GPL');
  };
  write('build/fetch-win-deps.js', fs.readFileSync(path.join(__dirname, '..', 'build', 'fetch-win-deps.js')));
  write('build/windows-media/build.sh', RECIPE);
  write('build/win-deps.json', JSON.stringify({ media: { recipe: 'build/windows-media/build.sh' }, 'yt-dlp': { version: '1', url: 'https://unreachable.invalid/yt-dlp.exe', sha256: sha('yt'), licences: [] } }));
  write('bin/yt-dlp.exe', 'yt');
  write('vendor/win-deps.stamp.json', JSON.stringify({ 'yt-dlp': { sha256: sha('yt'), files: ['bin/yt-dlp.exe'] } }));
  media('-1');
  const run = () => {
    const r = spawnSync(process.execPath, ['-e', "Object.defineProperty(process,'platform',{value:'win32'});require(process.argv[1])", at('build/fetch-win-deps.js')], { encoding: 'utf8' });
    return { status: r.status, said: r.stdout + r.stderr };
  };
  return { at, write, media, run, read: (rel) => fs.readFileSync(at(rel), 'utf8') };
}

test('our build is put in place once, and again when vendor/win-media holds another', (t) => {
  const w = tree(t);
  assert.match(w.run().said, /media: 4 files in place/);
  assert.strictEqual(w.read('bin/ffmpeg.exe'), 'ffmpeg.exe-1');
  assert.strictEqual(w.read('vendor/mpv/libmpv-2.dll'), 'libmpv-2.dll-1');
  assert.match(w.run().said, /media: already in place/);
  w.media('-2'); // the same script, run again
  assert.match(w.run().said, /media: 4 files in place/);
  assert.strictEqual(w.read('bin/ffmpeg.exe'), 'ffmpeg.exe-2');
});

test('the DLLs of the FFmpeg that was downloaded before go away', (t) => {
  const w = tree(t);
  w.write('bin/avcodec-62.dll', 'x'); w.write('vendor/win-licenses/ffmpeg-LICENSE.txt', 'x');
  const stamps = JSON.parse(w.read('vendor/win-deps.stamp.json'));
  w.write('vendor/win-deps.stamp.json', JSON.stringify({ ...stamps, ffmpeg: { sha256: 'old', files: ['bin/ffmpeg.exe', 'bin/avcodec-62.dll', 'vendor/win-licenses/ffmpeg-LICENSE.txt'] } }));
  assert.strictEqual(w.run().status, 0);
  assert.deepStrictEqual(fs.readdirSync(w.at('bin')).sort(), ['ffmpeg.exe', 'ffprobe.exe', 'yt-dlp.exe']);
  assert.deepStrictEqual(fs.readdirSync(w.at('vendor/win-licenses')), ['media-ffmpeg.txt']);
  assert.deepStrictEqual(Object.keys(JSON.parse(w.read('vendor/win-deps.stamp.json'))).sort(), ['media', 'yt-dlp']);
});

test('a build by another version of the script, or a file that is not the one it made, is refused', (t) => {
  const old = tree(t); old.media('-1', 'another script');
  const a = old.run(); assert.strictEqual(a.status, 1); assert.match(a.said, /built by another version of build\/windows-media\/build\.sh/);
  const changed = tree(t); changed.write('vendor/win-media/ffprobe.exe', 'changed');
  const b = changed.run(); assert.strictEqual(b.status, 1); assert.match(b.said, /ffprobe\.exe is not the file its SHA256SUMS names/);
  assert.ok(!fs.existsSync(changed.at('bin/ffmpeg.exe')), 'and nothing was put in place');
});
