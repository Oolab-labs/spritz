'use strict';

// Windows only, on the ffmpeg.exe that ships. build/windows-media/build.sh says part by part what goes into it, and
// libmpv-2.dll is made with the same libraries, so something left out there stops playing without a word. Both of these
// were left out once: DASH links did not open, and Thai subtitles were shown as nonsense.

const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const bin = (n) => path.join(__dirname, '..', 'bin', n);
const skip = process.platform !== 'win32' ? 'Windows only' : !fs.existsSync(bin('ffmpeg.exe')) ? 'bin/ffmpeg.exe is not there' : false;

function run(cwd, name, args) {
  const r = spawnSync(bin(name), ['-hide_banner', '-loglevel', 'error', ...args], { cwd, encoding: 'utf8', timeout: 60000 });
  assert.strictEqual(r.status, 0, name + ' ' + args.join(' ') + '\n' + (r.stderr || r.error));
  return r.stdout;
}
function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-formats-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('a DASH stream is read', { skip }, (t) => {
  const dir = folder(t);
  run(dir, 'ffmpeg.exe', ['-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=10:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-f', 'dash', 'film.mpd']);
  assert.match(run(dir, 'ffprobe.exe', ['-show_entries', 'format=format_name:stream=codec_name', '-of', 'csv=p=0', 'film.mpd']), /h264[\s\S]*dash/);
});

// The names are the ones uchardet gives a file, which is what the player passes on.
test('subtitles in older encodings are read by the names the player finds for them', { skip }, (t) => {
  const dir = folder(t);
  const cases = {
    'TIS-620': [Buffer.from('cac7d1cab4d5', 'hex'), 'สวัสดี'],
    'ISO-8859-11': [Buffer.from('cac7d1cab4d5', 'hex'), 'สวัสดี'],
    'MAC-CYRILLIC': [Buffer.from('8ff0e8e2e5f2', 'hex'), 'Привет'],
    'WINDOWS-1251': [Buffer.from('cff0e8e2e5f2', 'hex'), 'Привет'],
    'GB18030': [Buffer.from('c4e3bac3', 'hex'), '你好'],
    'SHIFT_JIS': [Buffer.from('93fa967b', 'hex'), '日本']
  };
  for (const [name, [bytes, text]] of Object.entries(cases)) {
    fs.writeFileSync(path.join(dir, 'a.srt'), Buffer.concat([Buffer.from('1\n00:00:00,000 --> 00:00:01,000\n'), bytes, Buffer.from('\n')]));
    assert.ok(run(dir, 'ffmpeg.exe', ['-sub_charenc', name, '-i', 'a.srt', '-f', 'srt', '-']).includes(text), name);
  }
});
