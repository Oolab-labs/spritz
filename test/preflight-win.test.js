'use strict';

// build/preflight-win.js looks at what a Windows package would be made FROM, before electron-builder
// starts: the media programs, the video addon, the icon. The Mac's preflight cannot do it. Run on a
// Windows tree as it was, it refused with five problems that were all about a Mac ("bin/yt-dlp is missing",
// "native/airplay has no compiled add-on") and never asked for libmpv-2.dll.

const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { check, holdsName } = require('../build/preflight-win');
const { ico } = require('../build/ico');
const { makePe } = require('./helpers/pe');

const EXPORTS = ['attachTestSurface', 'startPlayer', 'command', 'surfaceInfo'];
const YTDLP = makePe({ imports: ['KERNEL32.dll', 'msvcrt.dll'] });
const MEDIA = makePe({ imports: ['KERNEL32.dll', 'USER32.dll'] });
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
// What build/win-deps.json holds for the tree below: its own pins, so the test does not move when the real ones do.
const RECIPE = '#!/bin/bash\n# builds ffmpeg and libmpv\n';
const DEPS = { media: { recipe: 'build/windows-media/build.sh' }, 'yt-dlp': { sha256: sha(YTDLP) } };
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);

// A Windows tree that is ready to package. `edit` then spoils it for one test.
function tree(t, edit) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-winpre-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = (rel) => path.join(root, ...rel.split('/'));
  const write = (rel, content) => { fs.mkdirSync(path.dirname(file(rel)), { recursive: true }); fs.writeFileSync(file(rel), content); return file(rel); };
  const age = (rel, secondsAgo) => { const at = new Date(Date.now() - secondsAgo * 1000); fs.utimesSync(file(rel), at, at); };

  write('bin/ffmpeg.exe', MEDIA);
  write('bin/ffprobe.exe', MEDIA);
  write('bin/yt-dlp.exe', YTDLP);
  write('vendor/mpv/libmpv-2.dll', MEDIA);
  write('vendor/win-deps.stamp.json', JSON.stringify({ media: { recipe: sha(RECIPE), programs: Object.fromEntries(['bin/ffmpeg.exe', 'bin/ffprobe.exe', 'vendor/mpv/libmpv-2.dll'].map((f) => [f, sha(MEDIA)])) }, 'yt-dlp': { sha256: DEPS['yt-dlp'].sha256 } }));
  write('build/windows-media/build.sh', RECIPE);
  write('native/mpv/binding.gyp', '{ "targets": [] }');
  write('native/mpv/mpv_addon.mm', '  exports.Set("macOnlyThing", Napi::Function::New(env, X));');   // the Mac addon's source: not this build's
  write('native/mpv/win/mpv_addon_win.cc', EXPORTS.map((e) => `  exports.Set("${e}", Napi::Function::New(env, X));`).join('\n'));
  write('native/mpv/win/include/mpv/client.h', '/* mpv */');
  for (const f of ['native/mpv/binding.gyp', 'native/mpv/win/mpv_addon_win.cc', 'native/mpv/win/include/mpv/client.h']) age(f, 120);
  // "mpv_command" is there because the addon looks that function up in libmpv by name.
  write('native/mpv/build/Release/mpv_render.node', makePe({ imports: ['KERNEL32.dll', 'USER32.dll'], delayImports: ['node.exe'], tail: Buffer.from('\0mpv_command\0' + EXPORTS.join('\0') + '\0', 'latin1') }));
  write('build/icon.ico', ico([16, 32, 256].map((size) => ({ size, png: PNG }))));

  if (edit) edit({ root, write, age, remove: (rel) => fs.rmSync(file(rel), { recursive: true, force: true }) });
  return root;
}
const whats = (root) => check(root, DEPS).map((p) => p.what);
const refused = (root, re) => { const w = whats(root); assert.ok(w.some((x) => re.test(x)), 'expected a problem matching ' + re + ' in ' + JSON.stringify(w)); };

test('a complete Windows tree passes', (t) => {
  assert.deepStrictEqual(check(tree(t), DEPS), []);
});

test('a missing media program or player library is refused, not shipped', (t) => {
  refused(tree(t, ({ remove }) => remove('bin/ffmpeg.exe')), /^bin\/ffmpeg\.exe is missing/);
  refused(tree(t, ({ remove }) => remove('bin/ffprobe.exe')), /^bin\/ffprobe\.exe is missing/);
  refused(tree(t, ({ remove }) => remove('bin/yt-dlp.exe')), /^bin\/yt-dlp\.exe is missing — the package would ship without link playback/);
  refused(tree(t, ({ remove }) => remove('vendor/mpv/libmpv-2.dll')), /^vendor\/mpv\/libmpv-2\.dll is missing/);
});

// A checkout that once held somebody else's FFmpeg still has its DLLs, and everything in bin/ is packaged.
test('a program or library in bin/ that is not one of ours is refused', (t) => {
  refused(tree(t, ({ write }) => write('bin/avcodec-62.dll', MEDIA)), /^bin\/ holds avcodec-62\.dll, which Spritz does not use/);
  assert.deepStrictEqual(whats(tree(t, ({ write }) => write('bin/.gitkeep', ''))), []);
});

test('a media program that is not the file that was put there is refused', (t) => {
  for (const f of ['bin/ffmpeg.exe', 'bin/ffprobe.exe', 'vendor/mpv/libmpv-2.dll']) {
    assert.deepStrictEqual(whats(tree(t, ({ write }) => write(f, makePe({ imports: ['KERNEL32.dll'] })))), [f + ' is not the file build/fetch-win-deps.js put there']);
  }
});

// The Mac's names. A tree that holds bin/ffmpeg and no bin/ffmpeg.exe is a Mac tree.
test('the Mac\'s programs do not stand in for the Windows ones', (t) => {
  const root = tree(t, ({ write, remove }) => { for (const n of ['ffmpeg', 'ffprobe', 'yt-dlp']) { remove('bin/' + n + '.exe'); write('bin/' + n, 'not a real binary'); } });
  const w = whats(root);
  for (const n of ['ffmpeg', 'ffprobe', 'yt-dlp']) assert.ok(w.some((x) => x.startsWith('bin/' + n + '.exe is missing')), n + ' ' + JSON.stringify(w));
});

test('a program for another processor, or a file that is no program, is refused', (t) => {
  refused(tree(t, ({ write }) => write('bin/ffmpeg.exe', makePe({ machine: 'x86' }))), /^bin\/ffmpeg\.exe is built for x86, and the package is for x64/);
  refused(tree(t, ({ write }) => write('vendor/mpv/libmpv-2.dll', makePe({ machine: 'arm64' }))), /^vendor\/mpv\/libmpv-2\.dll is built for arm64/);
  refused(tree(t, ({ write }) => write('bin/ffprobe.exe', 'not a real binary')), /^bin\/ffprobe\.exe is not a Windows program/);
});

test('every problem carries the command that fixes it', (t) => {
  const root = tree(t, ({ remove }) => { remove('bin'); remove('vendor'); remove('native/mpv/build'); remove('build'); });
  const problems = check(root, DEPS);
  assert.ok(problems.length >= 6, JSON.stringify(problems.map((p) => p.what)));
  for (const p of problems) assert.ok(p.what && /npm run (fetch|rebuild):win|render-win-icon/.test(p.fix), JSON.stringify(p));
});

// ---- the addon ----

test('an unbuilt addon is refused', (t) => {
  refused(tree(t, ({ remove }) => remove('native/mpv/build')), /^native\/mpv\/build\/Release\/mpv_render\.node is missing — the app would launch and play nothing/);
});

test('an addon older than its source is refused', (t) => {
  const root = tree(t, ({ age }) => age('native/mpv/build/Release/mpv_render.node', 600));   // the source was edited after the last build
  const problems = check(root, DEPS);
  assert.strictEqual(problems.length, 1, JSON.stringify(problems));
  assert.match(problems[0].what, /^native\/mpv\/build\/Release\/mpv_render\.node is older than native\/mpv\/win\/mpv_addon_win\.cc \(and 2 more\)$/);
  assert.match(problems[0].fix, /npm run rebuild:win/);
});

test('a header or binding.gyp changed after the build counts as well', (t) => {
  const root = tree(t, ({ age }) => { age('native/mpv/build/Release/mpv_render.node', 60); age('native/mpv/win/include/mpv/client.h', 0); });
  refused(root, /mpv_render\.node is older than native\/mpv\/win\/include\/mpv\/client\.h$/);
});

// The Mac addon's source lies beside binding.gyp, and its age and its names are no business of this build:
// that mix-up is why the Windows source was moved into native/mpv/win.
test('the Mac addon\'s source does not make the Windows addon look stale', (t) => {
  const root = tree(t, ({ write }) => write('native/mpv/mpv_addon.mm', '  exports.Set("somethingNewOnTheMac", X);'));
  assert.deepStrictEqual(check(root, DEPS), []);
});

test('an addon missing a function its source exports is refused, even when it is newer than the source', (t) => {
  // The case modification times miss: an old addon copied in after a checkout is "newer" than everything.
  const root = tree(t, ({ write }) => write('native/mpv/build/Release/mpv_render.node', makePe({ tail: Buffer.from('\0attachTestSurface\0startPlayer\0command\0', 'latin1') })));
  refused(root, /^native\/mpv\/build\/Release\/mpv_render\.node lacks surfaceInfo, which its source exports/);
});

test('a name counts only as a whole string, not as the tail of a longer one', () => {
  const bytes = Buffer.from('\0mpv_command\0startPlayer\0', 'latin1');
  assert.strictEqual(holdsName(bytes, 'startPlayer'), true);
  assert.strictEqual(holdsName(bytes, 'mpv_command'), true);
  assert.strictEqual(holdsName(bytes, 'command'), false, '"command" here is only the end of "mpv_command"');
  assert.strictEqual(holdsName(bytes, 'start'), false, 'nor the beginning of a longer name');
  assert.strictEqual(holdsName(Buffer.from('command\0', 'latin1'), 'command'), true, 'at the very start of the file');
  // Whatever stands before the string, as long as it is not part of a name: a compiler does not promise a zero there.
  assert.strictEqual(holdsName(Buffer.concat([Buffer.from([0xff, 0x01]), Buffer.from('command\0', 'latin1')]), 'command'), true);
});

test('a missing export is found although the name is the tail of another string in the file', (t) => {
  const root = tree(t, ({ write }) => write('native/mpv/build/Release/mpv_render.node', makePe({ tail: Buffer.from('\0mpv_command\0attachTestSurface\0startPlayer\0surfaceInfo\0', 'latin1') })));
  refused(root, /mpv_render\.node lacks command, which its source exports/);
});

// ---- the builds whose source is offered ----

// The source attached to a release is what build/windows-media/build.sh fetched. Programs from anywhere else, or from
// another version of that script, would be passed on without theirs.
test('media programs that are not our own current build are refused', (t) => {
  const other = tree(t, ({ write }) => write('build/windows-media/build.sh', RECIPE + '# changed since\n'));
  refused(other, /^bin\/ffmpeg\.exe was built by another version of build\/windows-media\/build\.sh/);
  refused(other, /^vendor\/mpv\/libmpv-2\.dll was built by another version/);
  refused(tree(t, ({ remove }) => remove('build/windows-media')), /^build\/windows-media\/build\.sh is missing/);
  const byHand = tree(t, ({ remove }) => remove('vendor/win-deps.stamp.json'));
  const w = whats(byHand);
  assert.ok(w.some((x) => /^bin\/ffmpeg\.exe was not put there by build\/fetch-win-deps\.js/.test(x)), JSON.stringify(w));
  assert.ok(w.some((x) => /^vendor\/mpv\/libmpv-2\.dll was not put there by build\/fetch-win-deps\.js/.test(x)));
  assert.strictEqual(w.length, 3, 'yt-dlp.exe is its own download and is checked against the pin itself');
});

test('a yt-dlp.exe that is not the pinned file is refused', (t) => {
  const root = tree(t, ({ write }) => write('bin/yt-dlp.exe', makePe({ imports: ['KERNEL32.dll'] })));
  refused(root, /^bin\/yt-dlp\.exe is not the file pinned in build\/win-deps\.json/);
});

// ---- the icon ----

test('a missing or unusable icon is refused', (t) => {
  refused(tree(t, ({ remove }) => remove('build/icon.ico')), /^build\/icon\.ico is missing/);
  refused(tree(t, ({ write }) => write('build/icon.ico', 'icns')), /^build\/icon\.ico is not an icon file/);
  refused(tree(t, ({ write }) => write('build/icon.ico', ico([16, 32, 48].map((size) => ({ size, png: PNG }))))), /^build\/icon\.ico has no 256×256 image/);
});

test('paths in the problems are written with forward slashes on every machine', (t) => {
  const root = tree(t, ({ remove, age }) => { remove('bin/ffmpeg.exe'); age('native/mpv/build/Release/mpv_render.node', 600); });
  const w = whats(root);
  assert.ok(w.length >= 2);
  for (const x of w) assert.doesNotMatch(x, /\\/, x);
});

test('the real tree is checked without throwing', () => {
  // Whatever the answer is here, it must be an answer.
  assert.ok(Array.isArray(check(path.join(__dirname, '..'))));
});

// The Mac's preflight (build/preflight-dist.js) named an addon by path.relative, which answers with
// backslashes on Windows. Two of its tests look for 'native/airplay/build/Release/airplay.node' and failed on
// the Windows runner for that alone. Both preflights now print one spelling; on a Mac nothing changes.
test('the Mac preflight names files with forward slashes on every machine too', () => {
  const { printable } = require('../build/preflight-dist');
  assert.strictEqual(printable('native\\airplay\\build\\Release\\airplay.node', '\\'), 'native/airplay/build/Release/airplay.node');
  assert.strictEqual(printable('native/airplay/build/Release/airplay.node', '/'), 'native/airplay/build/Release/airplay.node');
  assert.strictEqual(printable('C:\\src\\spritz\\native\\mpv', '\\'), 'C:/src/spritz/native/mpv');
});
