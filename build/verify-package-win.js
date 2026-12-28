'use strict';

// Check the Windows app that was actually built (dist/win-unpacked), not the tree it was built from.
//
// The Windows counterpart of build/verify-package.js, and here for the same reason: a package can be built
// without an error, install, open its window, and still not work, because something it needs was left out
// or only exists on the machine that built it. The first .dmg had no native addons in it at all. Every
// check below is a fact about a file in the packaged app; each one, if false, gives exactly that kind of
// app. Nothing in the package is run, so this works on any machine that holds the folder.
//
// What the Mac check does with codesign, otool and Mach-O headers has no part here. What takes its place:
// the processor each program is built for, and the DLLs each one tells Windows it must find (build/pe.js).

const fs = require('fs');
const path = require('path');
const { peInfo, isWindowsDll } = require('./pe');
const { REQUIRED_LICENSES } = require('./verify-package');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'dist', 'win-unpacked');

const REQUIRED_BINS = ['ffmpeg.exe', 'ffprobe.exe', 'yt-dlp.exe'];
// Besides the texts both packages carry: those of the media programs, which build/windows-media/build.sh collects,
// and yt-dlp's own (build/fetch-win-deps.js keeps them, build/collect-licenses.js copies them on Windows).
const WINDOWS_LICENSES = [
  ['media-ffmpeg.txt', /GNU GENERAL PUBLIC LICENSE/i, 'the licence of the bundled FFmpeg'],
  ['media-mpv.txt', /GNU GENERAL PUBLIC LICENSE/i, 'the licence of libmpv-2.dll'],
  ['yt-dlp-THIRD_PARTY_LICENSES.txt', /mutagen/, 'the licences of what is inside yt-dlp.exe']
];

// The fuse "wire" in an Electron executable: this marker, one byte for the version, one for the count, then
// one byte per fuse ('0' off, '1' on, 'r' removed). Read here rather than through the electron-fuses command:
// that command is a script, which Windows will not start as a program, and the Mac check that uses it skips
// the question without a word when it is pointed at anything that is not a .app.
const FUSE_SENTINEL = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX';
const FUSE_NAMES = ['RunAsNode', 'EnableCookieEncryption', 'EnableNodeOptionsEnvironmentVariable', 'EnableNodeCliInspectArguments',
  'EnableEmbeddedAsarIntegrityValidation', 'OnlyLoadAppFromAsar', 'LoadBrowserProcessSpecificV8Snapshot', 'GrantFileProtocolExtraPrivileges'];
const FUSE_STATES = { 0x30: 'Disabled', 0x31: 'Enabled', 0x72: 'Removed' };
// A binary with RunAsNode on is a general Node interpreter that anything on the PC can start as Spritz.
const WANTED_FUSES = { RunAsNode: 'Disabled', EnableNodeOptionsEnvironmentVariable: 'Disabled', EnableNodeCliInspectArguments: 'Disabled',
  EnableEmbeddedAsarIntegrityValidation: 'Enabled', OnlyLoadAppFromAsar: 'Enabled' };

// { RunAsNode: 'Disabled', … } as the executable has them. Throws when it has no fuse wire.
function readFuses(file) {
  const exe = fs.readFileSync(file);
  const at = exe.indexOf(FUSE_SENTINEL);
  if (at < 0) throw new Error('it has no fuse marker: it is not an Electron executable');
  const wire = at + FUSE_SENTINEL.length;
  if (wire + 2 > exe.length || exe[wire] !== 1) throw new Error('its fuse version is ' + exe[wire] + ', and this check reads version 1');
  const count = exe[wire + 1];
  if (wire + 2 + count > exe.length) throw new Error('its fuse wire is cut short');
  const out = {};
  for (let i = 0; i < count; i++) {
    const b = exe[wire + 2 + i];
    out[FUSE_NAMES[i] || 'fuse ' + i] = FUSE_STATES[b] || 'unknown (0x' + b.toString(16) + ')';
  }
  return out;
}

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

// What a file is, when it is a program for some other system. A Mac build of the same checkout leaves such
// files where the packager picks them up (native/airplay, a lib folder of .dylib files, bin/ffmpeg).
function foreignProgram(file) {
  if (/\.dylib$/i.test(file)) return 'a Mac library';
  let head = Buffer.alloc(0);
  try { const fd = fs.openSync(file, 'r'); try { const b = Buffer.alloc(4); head = b.subarray(0, fs.readSync(fd, b, 0, 4, 0)); } finally { fs.closeSync(fd); } } catch (e) { return null; }
  if (head.length < 4) return null;
  const magic = head.readUInt32BE(0);
  if ([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0xbebafeca].includes(magic)) return 'a Mac program';
  if (magic === 0x7f454c46) return 'a Linux program';
  if (head[0] === 0x23 && head[1] === 0x21) return 'a script for a Unix shell';
  return null;
}

function verify(app) {
  const problems = [];
  if (!fs.existsSync(app)) return [{ what: `no packaged app at ${app}`, fix: 'npm run dist:win' }];
  // The same text on every machine: the tests, and whoever reads a CI log, see one spelling of a path.
  const rel = (p) => path.relative(app, p).split(path.sep).join('/');
  const resources = path.join(app, 'resources');
  const unpacked = path.join(resources, 'app.asar.unpacked');

  // Is this file a 64-bit Windows program? Returns what peInfo read, or null after reporting why not.
  const program = (file, fix) => {
    let size = -1;
    try { size = fs.statSync(file).size; } catch (e) { /* missing: the caller has said so */ return null; }
    if (!size) { problems.push({ what: `${rel(file)} is empty`, fix }); return null; }
    let info;
    try { info = peInfo(file); }
    catch (e) { problems.push({ what: `${rel(file)} is not a Windows program: ${e.message}`, fix }); return null; }
    if (info.machine !== 'x64') { problems.push({ what: `${rel(file)} is built for ${info.machine}, and the package is for x64`, fix }); return null; }
    return info;
  };

  // Every DLL a program names must be where Windows will look when it loads that program: in the program's
  // own folder, or in Windows itself. `host` is the one name an addon may leave to whoever loads it.
  const needs = (file, info, fix, host) => {
    const beside = new Set();
    try { for (const n of fs.readdirSync(path.dirname(file))) beside.add(n.toLowerCase()); } catch (e) { /* reported as missing elsewhere */ }
    const missing = [...new Set([...info.imports, ...info.delayImports])]
      .filter((n) => !beside.has(n.toLowerCase()) && !isWindowsDll(n) && n.toLowerCase() !== host);
    if (missing.length) {
      problems.push({
        what: `${rel(file)} needs ${missing.join(', ')}, which ${missing.length === 1 ? 'is' : 'are'} neither beside it nor part of Windows: it would not load on a PC that does not happen to have ${missing.length === 1 ? 'it' : 'them'}`,
        fix
      });
    }
  };

  // The program itself.
  const exe = path.join(app, 'Spritz.exe');
  if (!fs.existsSync(exe)) problems.push({ what: 'Spritz.exe is not in the package', fix: 'check that electron-builder finished, and build.productName in package.json' });
  else if (program(exe, 'build again: npm run dist:win')) {
    // Electron fuses, read back from the real binary: config says what we asked for, the binary says what we got.
    let fuses = null;
    try { fuses = readFuses(exe); }
    catch (e) { problems.push({ what: 'the Electron fuses of Spritz.exe could not be read: ' + e.message, fix: 'check that Spritz.exe is the executable electron-builder made, and build.electronFuses in package.json' }); }
    if (fuses) {
      for (const [name, want] of Object.entries(WANTED_FUSES)) {
        if (fuses[name] !== want) problems.push({ what: `Electron fuse ${name} is ${fuses[name] || 'not in this executable'}, expected ${want}`, fix: 'set build.electronFuses in package.json' });
      }
    }
  }

  // The media programs, at the path binPath() looks in at run time, with every DLL they load beside them.
  const resBin = path.join(resources, 'bin');
  for (const b of REQUIRED_BINS) {
    if (!fs.existsSync(path.join(resBin, b))) problems.push({ what: `${b} is not in the package`, fix: 'npm run fetch:win, and check build.extraResources maps bin/ → bin' });
  }
  let binNames = [];
  try { binNames = fs.readdirSync(resBin).sort(); } catch (e) { /* each program was reported above */ }
  for (const name of binNames) {
    const file = path.join(resBin, name);
    if (!/\.(exe|dll)$/i.test(name)) continue;
    const info = program(file, 'npm run fetch:win -- --force');
    if (info) needs(file, info, 'the programs build/windows-media/build.sh makes need only what is part of Windows: build them again; a DLL that does ship with every Windows belongs in WINDOWS_DLLS (build/pe.js)');
  }

  // The video addon. Its absence is silent: the app launches and plays nothing.
  const addon = path.join(unpacked, 'native', 'mpv', 'build', 'Release', 'mpv_render.node');
  if (!fs.existsSync(addon)) {
    problems.push({ what: 'mpv_render.node is not in the package — the app would launch and play nothing', fix: 'npm run rebuild:win; build.files must keep native/**/build/Release/*.node, and build.asarUnpack native/**/build/Release/**' });
  } else {
    const info = program(addon, 'npm run rebuild:win');
    // An addon names the program that loads it "node.exe"; node-gyp's loader hook points that at Spritz.exe.
    if (info) needs(addon, info, 'npm run rebuild:win builds it with the C runtime inside it; an addon that needs vcruntime140.dll only loads where Visual Studio or its redistributable is installed', 'node.exe');
  }

  // libmpv, where the addon looks for it: beside itself, then in vendor\mpv (LoadMpv in mpv_addon_win.cc).
  const libmpv = [path.join(path.dirname(addon), 'libmpv-2.dll'), path.join(unpacked, 'vendor', 'mpv', 'libmpv-2.dll')].find((p) => fs.existsSync(p));
  if (!libmpv) {
    problems.push({ what: 'libmpv-2.dll is not in the package (resources/app.asar.unpacked/vendor/mpv) — the app would launch and play nothing', fix: 'npm run fetch:win; build.files and build.asarUnpack must both keep vendor/mpv/**' });
  } else {
    const info = program(libmpv, 'npm run fetch:win -- --force');
    // The addon loads libmpv so that Windows looks for libmpv's own DLLs beside libmpv, not beside Spritz.exe.
    // If that ever changes in the addon, this is the rule to change with it.
    if (info) needs(libmpv, info, 'build/win-after-pack.js copies Electron\'s vulkan-1.dll beside libmpv-2.dll while electron-builder runs; check that package.json still names build/app-uuid.js as afterPack. Anything else it needs has to come with the libmpv build');
  }

  // Nothing made for another system may ride along. The packager copies what it finds: an AirPlay addon or
  // a folder of .dylib files left by a Mac build of this checkout would go into the installer as they are.
  for (const dir of [resBin, path.join(unpacked, 'native'), path.join(unpacked, 'vendor')]) {
    for (const f of walk(dir)) {
      const kind = foreignProgram(f);
      if (kind) problems.push({ what: `${rel(f)} is ${kind}, in a Windows package`, fix: 'it was left in the tree by a build for another system: delete it there (native/airplay/build, native/nowplaying/build, native/mpv/build/Release/lib, anything in bin/ that is not an .exe or .dll) and build again' });
    }
  }

  // The Spritz Receiver installer rides inside the app so a person who has the app has the TV app,
  // at the version this app was released with (see src/main/receiver-version.js).
  let ipks = [];
  try { ipks = fs.readdirSync(path.join(resources, 'receiver')).filter((f) => f.endsWith('.ipk')); } catch (e) {}
  if (!ipks.length) {
    problems.push({ what: 'the Spritz Receiver .ipk is not in the package (resources/receiver)', fix: 'npm run package:receiver, and check build.extraResources maps dist-receiver' });
  } else {
    const want = require(path.join(ROOT, 'webos-receiver', 'appinfo.json')).version;
    if (!ipks.some((f) => f.includes('_' + want + '_'))) {
      problems.push({ what: `the packaged receiver .ipk (${ipks.join(', ')}) is not version ${want}`, fix: 'npm run package:receiver' });
    }
  }

  // The licence texts. The package conveys GPL programs and Chromium, whose licences must travel with it.
  const licDir = path.join(resources, 'licenses');
  for (const [name, pattern, why] of [...REQUIRED_LICENSES, ...WINDOWS_LICENSES]) {
    let text = null;
    try { text = fs.readFileSync(path.join(licDir, name), 'utf8'); } catch (e) { /* missing */ }
    if (text === null) problems.push({ what: `resources/licenses/${name} is not in the package (${why})`, fix: 'node build/collect-licenses.js (after npm run fetch:win), and check build.extraResources maps dist-licenses → licenses' });
    else if (!text.trim()) problems.push({ what: `resources/licenses/${name} is empty`, fix: 'node build/collect-licenses.js' });
    else if (!pattern.test(text.slice(0, 20000))) problems.push({ what: `resources/licenses/${name} does not look like ${/GNU GENERAL/.test(pattern.source) ? 'the GPL' : 'what it should be'}`, fix: 'node build/collect-licenses.js' });
  }

  // Every npm package the code needs must be inside app.asar. A symlinked node_modules once made
  // electron-builder drop WebTorrent's whole dependency tree while the package check stayed green.
  const asarFile = path.join(resources, 'app.asar');
  if (fs.existsSync(asarFile)) {
    try {
      const { readAsar, missingDependencies } = require('./asar-deps');
      const missing = missingDependencies(readAsar(asarFile));
      if (missing.length) problems.push({
        what: `${missing.length} npm package${missing.length === 1 ? ' is' : 's are'} missing from app.asar: ` +
          missing.slice(0, 6).map((m) => `${m.name} (needed by ${m.neededBy})`).join(', ') + (missing.length > 6 ? ', …' : ''),
        fix: 'build from a real node_modules (not a symlink); electron-builder logs "cannot find path for dependency" when it drops them'
      });
    } catch (e) { problems.push({ what: 'cannot read the dependencies inside app.asar: ' + e.message, fix: 'rebuild the package' }); }
  } else problems.push({ what: 'app.asar is not in the package', fix: 'check build.asar in package.json' });

  // Files libmpv opens itself (Anime4K shaders) must be unpacked from app.asar — native code cannot
  // read inside an archive, and the failure is silent (the UI still reports the mode as active).
  if (!fs.existsSync(path.join(unpacked, 'vendor', 'shaders', 'anime4k', 'Anime4K_Clamp_Highlights.glsl'))) {
    problems.push({ what: 'Anime4K shaders are not unpacked (vendor/shaders is missing from app.asar.unpacked) — libmpv cannot read them from the archive', fix: 'add vendor/shaders/** to build.asarUnpack' });
  }
  return problems;
}

module.exports = { verify, readFuses };

if (require.main === module) {
  const problems = verify(APP);
  if (!problems.length) {
    console.log('Windows package verified: the programs, the addon and every DLL they need are in it, and it is built as configured');
    process.exit(0);
  }
  console.error(`\npackage verification FAILED — ${problems.length} problem${problems.length === 1 ? '' : 's'} in the built Windows app:\n`);
  for (const p of problems) console.error(`  ✗ ${p.what}\n    → ${p.fix}\n`);
  process.exit(1);
}
