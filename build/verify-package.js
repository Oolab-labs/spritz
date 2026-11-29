'use strict';

// Check the app that was actually built, not the tree it was built from.
//
// build/preflight-dist.js checks the inputs and cannot see this: it passed a tree that produced a
// .dmg containing no native addons at all. `!native/**/build/**` excluded everything under build/,
// which is exactly where the compiled .node files live, so the packaged app had no mpv, no AirPlay
// and no now-playing — it would have launched and played nothing. Nothing failed; the build was
// green and the package was hollow.
//
// The only way to catch that is to look inside the result. Every check below is a fact about a file
// in the packaged app.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const ARCH = process.env.SPRITZ_ARCH || 'arm64';
const APP_DIR = ARCH === 'x64' ? 'mac' : 'mac-arm64';
const APP = path.join(ROOT, 'dist', APP_DIR, 'Spritz.app');

const REQUIRED_ADDONS = ['mpv_render.node', 'airplay.node', 'nowplaying.node'];
const REQUIRED_BINS = ['ffmpeg', 'ffprobe', 'yt-dlp'];
const { libraryFamily, uncoveredLibraries } = require('./licenses');

// Licence texts that must travel inside the app (build/collect-licenses.js makes them). What each must contain
// guards against a file that is present but is not what it claims to be.
const REQUIRED_LICENSES = [
  ['LICENSE', /GNU GENERAL PUBLIC LICENSE/i, 'the GPL itself: Spritz is GPL-3.0-or-later and the app conveys GPL binaries'],
  ['THIRD_PARTY_NOTICES.md', /Third-Party Notices/i, 'the list of bundled components, versions and licences'],
  ['LICENSES.chromium.html', /./, 'Chromium and its dependencies, whose licences require reproduction'],
  ['ELECTRON-LICENSE', /./, 'the Electron licence'],
  ['npm-licenses.txt', /./, 'the licences of the bundled npm packages']
];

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

function homebrewRefs(file) {
  try {
    const out = execFileSync('otool', ['-L', file], { encoding: 'utf8', timeout: 20000 });
    return out.split('\n').slice(1).map((l) => l.trim().split(' ')[0]).filter((l) => l.startsWith('/opt/homebrew') || l.startsWith('/opt/local'));
  } catch (e) { return []; }
}

function verify(app) {
  const problems = [];
  if (!fs.existsSync(app)) return [{ what: `no packaged app at ${app}`, fix: 'npm run dist' }];
  try {
    for (const file of require('./app-uuid').verifyUuids(app)) problems.push({ what: `executable UUID is not isolated: ${file}`, fix: 'run the afterPack UUID hook before signing' });
  } catch (error) { problems.push({ what: `cannot verify executable UUIDs: ${error.message}`, fix: 'rebuild the macOS package' }); }
  const files = walk(app);
  const base = (p) => path.basename(p);

  // The media binaries, at the path binPath() looks in at runtime.
  const resBin = path.join(app, 'Contents', 'Resources', 'bin');
  for (const b of REQUIRED_BINS) {
    const p = path.join(resBin, b);
    if (!fs.existsSync(p)) problems.push({ what: `${b} is not in the package`, fix: 'check build.extraResources maps bin/ → bin' });
  }
  // yt-dlp has to be the standalone build; the Homebrew shim is a Python script bound to this Mac.
  const ytdlp = path.join(resBin, 'yt-dlp');
  if (fs.existsSync(ytdlp)) {
    let head = '';
    try { const fd = fs.openSync(ytdlp, 'r'); const b = Buffer.alloc(64); const n = fs.readSync(fd, b, 0, 64, 0); fs.closeSync(fd); head = b.subarray(0, n).toString('utf8'); } catch (e) {}
    if (head.startsWith('#!')) problems.push({ what: 'the packaged yt-dlp is a script, not a self-contained binary', fix: 'see build/preflight-dist.js — use yt-dlp_macos' });
  }

  // The addons. Their absence is silent: the app launches and plays nothing.
  for (const a of REQUIRED_ADDONS) {
    if (!files.some((f) => base(f) === a)) {
      problems.push({ what: `${a} is not in the package — the app would launch and play nothing`, fix: 'build.files excludes native/**/build/**; re-include native/**/build/Release/*.node after it' });
    }
  }

  // Nothing may point at a library that only exists on the build machine.
  for (const f of files) {
    if (!/\.(node|dylib)$/.test(f) && !REQUIRED_BINS.includes(base(f))) continue;
    const leaks = homebrewRefs(f);
    if (leaks.length) {
      problems.push({ what: `${path.relative(app, f)} links ${path.basename(leaks[0])} from the local package manager`, fix: './build/bundle-dylibs.sh — see README' });
    }
  }

  // Nothing we bundle may be built for a newer macOS than the app declares: dyld refuses such a library,
  // so the app opens and then cannot play. Every release promised macOS 11 while its Homebrew libraries
  // needed 26 and 27, and nothing failed, because the only Mac it ran on was the one that built it.
  {
    const { minosOf, tooNew } = require('./macho-minos');
    let declared = null;
    try { declared = execFileSync('plutil', ['-extract', 'LSMinimumSystemVersion', 'raw', path.join(app, 'Contents', 'Info.plist')], { encoding: 'utf8', timeout: 20000 }).trim(); } catch (e) { /* fixture packages have no Info.plist */ }
    if (declared) {
      const resources = path.join(app, 'Contents', 'Resources') + path.sep;
      const ours = files.filter((f) => f.startsWith(resources) && (/\.(node|dylib)$/.test(f) || REQUIRED_BINS.includes(base(f))));
      const newer = tooNew(ours.map((f) => ({ file: f, minos: minosOf(f) })), declared);
      if (newer.length) {
        problems.push({
          what: `${newer.length} bundled binar${newer.length === 1 ? 'y is' : 'ies are'} built for a newer macOS than the app declares (${declared}): ` +
            newer.slice(0, 4).map((n) => `${path.basename(n.file)} needs ${n.minos}`).join(', ') + (newer.length > 4 ? ', …' : ''),
          fix: 'raise build.mac.minimumSystemVersion (and what the README, site and notes promise), or rebuild those libraries for an older target'
        });
      }
    }
  }

  // An addon that ships without the libraries it was relocated onto is as broken as one that was
  // never packaged, and looks fine in a file listing.
  const mpv = files.find((f) => base(f) === 'mpv_render.node');
  if (mpv) {
    const refs = (() => { try { return execFileSync('otool', ['-L', mpv], { encoding: 'utf8', timeout: 20000 }); } catch (e) { return ''; } })();
    const m = /@loader_path\/lib\/(\S+\.dylib)/.exec(refs);
    if (m && !fs.existsSync(path.join(path.dirname(mpv), 'lib', m[1]))) {
      problems.push({ what: `mpv_render.node expects lib/${m[1]} beside it and it was not packaged`, fix: 'include native/**/build/Release/lib/** in build.files and asarUnpack' });
    }
  }
  // The bundle must carry a valid signature of its own. Building with signing skipped leaves Electron's
  // stock one (identifier "Electron", no sealed resources), which fails verification and makes macOS
  // treat the app as a different one from the copy the user granted Local Network access. Checked only
  // on a real bundle (one with an executable); the fixture packages in the unit tests have none.
  if (fs.existsSync(path.join(app, 'Contents', 'MacOS'))) {
    try { execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'pipe', timeout: 60000 }); }
    catch (e) {
      problems.push({ what: 'the app bundle signature does not verify: ' + String(e.stderr || e.message).split('\n')[0],
        fix: 'build with build.mac.identity "-" (ad hoc) or a Developer ID; do not skip signing' });
    }
  }

  // Electron fuses, read back from the real binary: config says what we asked for, the binary says what
  // we got. A binary with RunAsNode on is a general Node interpreter that inherits the app's entitlements.
  if (fs.existsSync(path.join(app, 'Contents', 'MacOS'))) {
    const WANT = { RunAsNode: 'Disabled', EnableNodeOptionsEnvironmentVariable: 'Disabled', EnableNodeCliInspectArguments: 'Disabled',
      EnableEmbeddedAsarIntegrityValidation: 'Enabled', OnlyLoadAppFromAsar: 'Enabled' };
    let text = '';
    try { text = execFileSync(path.join(ROOT, 'node_modules', '.bin', 'electron-fuses'), ['read', '--app', app], { encoding: 'utf8', timeout: 60000 }); }
    catch (e) { problems.push({ what: 'the Electron fuses of the built app could not be read: ' + String(e.message).split('\n')[0], fix: 'check @electron/fuses is installed and the app is an Electron bundle' }); }
    if (text) {
      for (const [name, want] of Object.entries(WANT)) {
        const m = new RegExp('\\b' + name + ' is (Enabled|Disabled)').exec(text);
        if (!m || m[1] !== want) problems.push({ what: `Electron fuse ${name} is ${m ? m[1] : 'unreadable'}, expected ${want}`, fix: 'set build.electronFuses in package.json' });
      }
    }
  }

  // The Spritz Receiver installer rides inside the app so a person who has the Mac app has the TV app,
  // at the version this Mac app was released with (see src/main/receiver-version.js).
  const recDir = path.join(app, 'Contents', 'Resources', 'receiver');
  let ipks = [];
  try { ipks = fs.readdirSync(recDir).filter((f) => f.endsWith('.ipk')); } catch (e) {}
  if (!ipks.length) {
    problems.push({ what: 'the Spritz Receiver .ipk is not in the package (Contents/Resources/receiver)', fix: 'npm run package:receiver, and check build.extraResources maps dist-receiver' });
  } else {
    const want = require(path.join(ROOT, 'webos-receiver', 'appinfo.json')).version;
    if (!ipks.some((f) => f.includes('_' + want + '_'))) {
      problems.push({ what: `the packaged receiver .ipk (${ipks.join(', ')}) is not version ${want}`, fix: 'npm run package:receiver' });
    }
  }
  // The licence texts. An app that conveys GPL binaries and BSD-licensed Chromium has to carry the licences
  // with it; the first release candidates carried none at all, and a green build said nothing.
  const licDir = path.join(app, 'Contents', 'Resources', 'licenses');
  for (const [name, pattern, why] of REQUIRED_LICENSES) {
    const f = path.join(licDir, name);
    let text = null;
    try { text = fs.readFileSync(f, 'utf8'); } catch (e) { /* missing */ }
    if (text === null) problems.push({ what: `Contents/Resources/licenses/${name} is not in the package (${why})`, fix: 'node build/collect-licenses.js, and check build.extraResources maps dist-licenses → licenses' });
    else if (!text.trim()) problems.push({ what: `Contents/Resources/licenses/${name} is empty`, fix: 'node build/collect-licenses.js' });
    else if (!pattern.test(text.slice(0, 20000))) problems.push({ what: `Contents/Resources/licenses/${name} does not look like ${name === 'LICENSE' ? 'the GPL' : 'what it should be'}`, fix: 'node build/collect-licenses.js' });
  }
  // Every shared library the build bundles must be named in the notices. Skipped on CI, where Homebrew's
  // ffmpeg stands in and brings dozens of libraries the release build does not contain.
  if (!process.env.CI) {
    let notices = null;
    try { notices = fs.readFileSync(path.join(licDir, 'THIRD_PARTY_NOTICES.md'), 'utf8'); } catch (e) { /* reported above */ }
    if (notices !== null) {
      // Only the libraries WE bundle (under Contents/Resources). Electron's own (libEGL, libGLESv2, swiftshader, ...)
      // are Chromium's, and Chromium's licence page covers them.
      const resources = path.join(app, 'Contents', 'Resources') + path.sep;
      const families = [...new Set(files.filter((f) => f.endsWith('.dylib') && f.startsWith(resources)).map((f) => libraryFamily(base(f))).filter(Boolean))];
      for (const lib of uncoveredLibraries(families, notices)) {
        problems.push({ what: `${lib} is bundled but THIRD_PARTY_NOTICES.md never names it`, fix: 'add it (version, licence, source) to THIRD_PARTY_NOTICES.md' });
      }
    }
  }
  // Every npm package the code needs must be inside app.asar. A symlinked node_modules once made
  // electron-builder drop WebTorrent's whole dependency tree while this check stayed green.
  const asarFile = path.join(app, 'Contents', 'Resources', 'app.asar');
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
  const shader = path.join(app, 'Contents', 'Resources', 'app.asar.unpacked', 'vendor', 'shaders', 'anime4k', 'Anime4K_Clamp_Highlights.glsl');
  if (!fs.existsSync(shader)) {
    problems.push({ what: 'Anime4K shaders are not unpacked (vendor/shaders is missing from app.asar.unpacked) — libmpv cannot read them from the archive', fix: 'add vendor/shaders/** to build.asarUnpack' });
  }
  return problems;
}

module.exports = { verify };

if (require.main === module) {
  const problems = verify(APP);
  if (!problems.length) {
    console.log('package verified: binaries, addons and libraries are all present and self-contained');
    process.exit(0);
  }
  console.error(`\npackage verification FAILED — ${problems.length} problem${problems.length === 1 ? '' : 's'} in the built app:\n`);
  for (const p of problems) console.error(`  ✗ ${p.what}\n    → ${p.fix}\n`);
  process.exit(1);
}
