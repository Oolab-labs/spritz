'use strict';

// Refuse to package a Windows build from a tree that would give an app that does not work.
//
// The Windows counterpart of build/preflight-dist.js. That one describes a Mac tree (Homebrew's libraries,
// the entitlements, three addons) and refuses every Windows tree for reasons that do not apply to it. This
// one asks the questions a Windows tree can get wrong, before electron-builder spends minutes on a package
// that build/verify-package-win.js would then refuse. Everything here is a fact about a file on disk, and
// every refusal names the command that fixes it.
//
// Two things only this script can see, because the finished package no longer shows them:
//   - an addon built from older source than the tree holds (the Mac shipped a release candidate that way);
//   - programs in bin/ and vendor/mpv that are not ours: ffmpeg and libmpv built by the script in
//     build/windows-media as it is now, and the yt-dlp pinned in build/win-deps.json. The source offered with a
//     release is the source of those.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { peInfo } = require('./pe');
const { icoImages } = require('./ico');

const ROOT = path.join(__dirname, '..');
const PROGRAMS = ['ffmpeg.exe', 'ffprobe.exe', 'yt-dlp.exe'];
const SOURCE_EXT = /\.(cc|cpp|c|h|hpp)$/;

function walk(dir, out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

function sha256(file) {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.allocUnsafe(1 << 20);
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0;) h.update(buf.subarray(0, n));
  } finally { fs.closeSync(fd); }
  return h.digest('hex');
}

// Does the compiled addon hold this name as a whole string? Node-API functions are registered by name when
// the addon loads, so each name is a string in the file, ended by a zero byte. What stands before it must not
// be part of a longer name: "command" is also the tail of "mpv_command", which the addon holds for another reason.
function holdsName(bytes, name) {
  const needle = Buffer.from(name + '\0', 'latin1');
  for (let at = bytes.indexOf(needle); at >= 0; at = bytes.indexOf(needle, at + 1)) {
    if (at === 0 || !/[A-Za-z0-9_$]/.test(String.fromCharCode(bytes[at - 1]))) return true;
  }
  return false;
}

// Returns a list of problems, each { what, fix }. Empty means ready to package.
// `root` is a parameter so that this is tested against small trees, and `deps` so that a test can pin its own.
function check(root, deps = require('./win-deps.json')) {
  const problems = [];
  const at = (...p) => path.join(root, ...p);
  // With forward slashes on every machine: a problem reads the same in a log from Windows and in a test on a Mac.
  const rel = (p) => path.relative(root, p).split(path.sep).join('/');

  // A program for 64-bit Windows, or a problem that says what it is instead.
  const program = (file, fix, without) => {
    if (!fs.existsSync(file)) { problems.push({ what: `${rel(file)} is missing — ${without}`, fix }); return false; }
    let info;
    try { info = peInfo(file); }
    catch (e) { problems.push({ what: `${rel(file)} is not a Windows program: ${e.message}`, fix }); return false; }
    if (info.machine !== 'x64') { problems.push({ what: `${rel(file)} is built for ${info.machine}, and the package is for x64`, fix }); return false; }
    return true;
  };

  // The media programs. build.extraResources copies bin/ to resources\bin, the only place the packaged app
  // looks for them (src/main/bin-path.js).
  const FETCH = 'npm run fetch:win';
  const haveFfmpeg = program(at('bin', 'ffmpeg.exe'), FETCH, 'the package would ship without it');
  const haveFfprobe = program(at('bin', 'ffprobe.exe'), FETCH, 'the package would ship without it');
  const haveYtdlp = program(at('bin', 'yt-dlp.exe'), FETCH, 'the package would ship without link playback');
  const haveMpv = program(at('vendor', 'mpv', 'libmpv-2.dll'), FETCH, 'the player would have nothing to play with');

  // They must be the builds whose source we hold. build/fetch-win-deps.js records what it put in place;
  // yt-dlp.exe is its own download, so it is checked against the pin directly.
  let stamps = {};
  try { stamps = JSON.parse(fs.readFileSync(at('vendor', 'win-deps.stamp.json'), 'utf8')) || {}; } catch (e) { /* nothing was fetched by the script */ }
  const pinned = (name) => String((deps[name] || {}).sha256 || '').toLowerCase();
  let want = '';
  try { want = sha256(at(...deps.media.recipe.split('/'))); } catch (e) { problems.push({ what: `${deps.media.recipe} is missing — it is what the media programs are built by`, fix: 'npm run fetch:win needs it: git checkout ' + deps.media.recipe }); }
  for (const [have, file] of [[haveFfmpeg, 'bin/ffmpeg.exe'], [haveFfprobe, 'bin/ffprobe.exe'], [haveMpv, 'vendor/mpv/libmpv-2.dll']]) {
    if (!have || !want) continue;
    const got = String((stamps.media || {}).recipe || '');
    if (!got) problems.push({ what: `${file} was not put there by build/fetch-win-deps.js, so it is not known to be our own build, whose source we can offer`, fix: FETCH + ' -- --force' });
    else if (got !== want) problems.push({ what: `${file} was built by another version of ${deps.media.recipe}`, fix: `build it again (docs/windows.md), then ${FETCH}` });
    else if (sha256(at(...file.split('/'))) !== (stamps.media.programs || {})[file]) problems.push({ what: `${file} is not the file build/fetch-win-deps.js put there`, fix: FETCH + ' -- --force' });
  }
  if (haveYtdlp) {
    const got = sha256(at('bin', 'yt-dlp.exe'));
    if (got !== pinned('yt-dlp')) problems.push({ what: `bin/yt-dlp.exe is not the file pinned in build/win-deps.json (it is ${got.slice(0, 12)}…, the pin is ${pinned('yt-dlp').slice(0, 12)}…)`, fix: FETCH + ' -- --force' });
  }

  // Everything in bin/ is packaged, and only for these do we hold the source.
  let others = [];
  try { others = fs.readdirSync(at('bin')).filter((n) => /\.(exe|dll)$/i.test(n) && !PROGRAMS.includes(n.toLowerCase())).sort(); } catch (e) { /* reported above */ }
  if (others.length) problems.push({ what: `bin/ holds ${others.join(', ')}, which Spritz does not use and has no source for`, fix: 'delete it there; everything in bin/ goes into the package' });

  // The video addon: present, for x64, and built from the source that is in the tree now.
  const REBUILD = 'npm run rebuild:win';
  const addon = at('native', 'mpv', 'build', 'Release', 'mpv_render.node');
  if (program(addon, REBUILD, 'the app would launch and play nothing')) {
    const gyp = at('native', 'mpv', 'binding.gyp');
    // The addon's own code first, then the headers it includes, then binding.gyp: the first one found newer
    // is the one a problem names, and that should be the file somebody edited.
    const header = (f) => /\.(h|hpp)$/.test(f);
    const code = walk(at('native', 'mpv', 'win')).filter((f) => SOURCE_EXT.test(f)).sort((a, b) => header(a) - header(b) || (a < b ? -1 : a > b ? 1 : 0));
    const sources = [...code, ...(fs.existsSync(gyp) ? [gyp] : [])];
    const builtAt = fs.statSync(addon).mtimeMs;
    const newer = sources.filter((s) => fs.statSync(s).mtimeMs > builtAt);
    if (newer.length) problems.push({ what: `${rel(addon)} is older than ${rel(newer[0])}${newer.length > 1 ? ` (and ${newer.length - 1} more)` : ''}`, fix: REBUILD });
    const exported = new Set();
    for (const src of code.filter((f) => !header(f))) {
      for (const m of fs.readFileSync(src, 'utf8').matchAll(/exports\.Set\(\s*"([A-Za-z_$][\w$]*)"/g)) exported.add(m[1]);
    }
    const bytes = fs.readFileSync(addon);
    const missing = [...exported].filter((name) => !holdsName(bytes, name));
    if (missing.length) problems.push({ what: `${rel(addon)} lacks ${missing.join(', ')}, which its source exports — it was built from older source`, fix: REBUILD });
  }

  // The icon. package.json names build/icon.ico for Windows; it is drawn, not committed.
  const icon = at('build', 'icon.ico');
  let images = null;
  try { images = icoImages(fs.readFileSync(icon)); } catch (e) { /* missing */ }
  const DRAW = 'electron build/render-win-icon.js';
  if (!fs.existsSync(icon)) problems.push({ what: 'build/icon.ico is missing — the program and its installer would have no Spritz icon', fix: DRAW });
  else if (!images) problems.push({ what: 'build/icon.ico is not an icon file', fix: DRAW });
  else if (!images.some((im) => im.width === 256 && im.height === 256)) problems.push({ what: 'build/icon.ico has no 256×256 image, which electron-builder requires', fix: DRAW });

  return problems;
}

module.exports = { check, holdsName };

if (require.main === module) {
  const problems = check(ROOT);
  if (!problems.length) {
    console.log('preflight: ready to package for Windows');
    process.exit(0);
  }
  console.error(`\npreflight: refusing to package — ${problems.length} problem${problems.length === 1 ? '' : 's'} that would only show up once the app is installed:\n`);
  for (const p of problems) console.error(`  ✗ ${p.what}\n    → ${p.fix}\n`);
  process.exit(1);
}
