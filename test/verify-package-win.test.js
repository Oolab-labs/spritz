'use strict';

// A broken package is not a broken build: electron-builder makes an installer without the player library
// in it as readily as one with it, and the result installs, opens its window and plays nothing. The Mac
// has build/verify-package.js for that; these check that its Windows counterpart refuses each such package.
//
// Every case is a small made-up dist/win-unpacked with real (tiny) Windows program files in it, so the
// suite runs the Windows rules on the Mac too. The same check was also run against a real unpacked build
// made from the pinned ffmpeg, libmpv and yt-dlp downloads.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { verify, readFuses } = require('../build/verify-package-win');
const { bundleVulkanLoader } = require('../build/win-after-pack');
const { makePe } = require('./helpers/pe');
const { writeAsar } = require('./helpers/asar');

const SENTINEL = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX';
// RunAsNode, CookieEncryption, NodeOptions, Inspect, AsarIntegrity, OnlyLoadAppFromAsar, V8Snapshot, FileProtocol
const HARDENED = '00001100';
const STOCK = '10110001';   // what an Electron executable has before electron-builder flips anything
const fuseWire = (states) => Buffer.concat([Buffer.from(SENTINEL, 'latin1'), Buffer.from([1, states.length]), Buffer.from(states, 'latin1')]);

const RECEIVER = require('../webos-receiver/appinfo.json').version;
const LICENSES = {
  LICENSE: 'GNU GENERAL PUBLIC LICENSE\nVersion 3',
  'THIRD_PARTY_NOTICES.md': '# Third-Party Notices\nFFmpeg, x264, libass',
  'LICENSES.chromium.html': '<html>chromium</html>',
  'ELECTRON-LICENSE': 'MIT',
  'npm-licenses.txt': 'a@1.0.0 (MIT)',
  'media-ffmpeg.txt': '                    GNU GENERAL PUBLIC LICENSE\n                       Version 3, 29 June 2007',
  'media-mpv.txt': '                    GNU GENERAL PUBLIC LICENSE\n                       Version 2, June 1991',
  'yt-dlp-THIRD_PARTY_LICENSES.txt': 'Python and others\n'.repeat(12000) + 'mutagen | GPL-2.0-or-later' // as far down as in the real file
};

// A complete package, as electron-builder lays one out. `edit(app, write)` then spoils it for one test.
function packagedApp(t, edit) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-winpkg-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const app = path.join(root, 'win-unpacked');
  const write = (rel, content) => { const p = path.join(app, ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, content); return p; };

  write('Spritz.exe', makePe({ imports: ['KERNEL32.dll', 'USER32.dll'], delayImports: ['ffmpeg.dll'], tail: fuseWire(HARDENED) }));
  write('vulkan-1.dll', makePe({ imports: ['KERNEL32.dll'] }));          // Electron's own copy, beside the executable
  // FFmpeg's shared build: two programs and the DLLs they load, which load each other.
  write('resources/bin/ffmpeg.exe', makePe({ imports: ['KERNEL32.dll', 'SHELL32.dll', 'api-ms-win-crt-heap-l1-1-0.dll', 'avcodec-62.dll', 'avutil-60.dll'] }));
  write('resources/bin/ffprobe.exe', makePe({ imports: ['KERNEL32.dll', 'avcodec-62.dll', 'avutil-60.dll'] }));
  write('resources/bin/avcodec-62.dll', makePe({ imports: ['KERNEL32.dll', 'ole32.dll', 'avutil-60.dll'] }));
  write('resources/bin/avutil-60.dll', makePe({ imports: ['KERNEL32.dll', 'bcrypt.dll'] }));
  write('resources/bin/yt-dlp.exe', makePe({ imports: ['ADVAPI32.dll', 'KERNEL32.dll', 'msvcrt.dll', 'USER32.dll'] }));
  write('resources/app.asar.unpacked/native/mpv/build/Release/mpv_render.node', makePe({ imports: ['KERNEL32.dll', 'USER32.dll', 'GDI32.dll', 'COMCTL32.dll'], delayImports: ['node.exe'] }));
  write('resources/app.asar.unpacked/vendor/mpv/libmpv-2.dll', makePe({ imports: ['KERNEL32.dll', 'USER32.dll', 'vulkan-1.dll', 'OPENGL32.dll'] }));
  write('resources/app.asar.unpacked/vendor/mpv/vulkan-1.dll', makePe({ imports: ['KERNEL32.dll'] }));
  write('resources/app.asar.unpacked/vendor/shaders/anime4k/Anime4K_Clamp_Highlights.glsl', '// shader');
  write('resources/receiver/com.spritz.receiver_' + RECEIVER + '_all.ipk', 'ipk');
  for (const [name, text] of Object.entries(LICENSES)) write('resources/licenses/' + name, text);
  fs.mkdirSync(path.join(app, 'resources'), { recursive: true });
  writeAsar(path.join(app, 'resources', 'app.asar'), { 'package.json': JSON.stringify({ name: 'spritz', dependencies: {} }) });

  if (edit) edit({ app, write, remove: (rel) => fs.rmSync(path.join(app, ...rel.split('/')), { recursive: true, force: true }) });
  return app;
}
const whats = (app) => verify(app).map((p) => p.what);
const refused = (app, re) => { const w = whats(app); assert.ok(w.some((x) => re.test(x)), 'expected a problem matching ' + re + ' in ' + JSON.stringify(w)); };

test('a complete Windows package passes', (t) => {
  assert.deepStrictEqual(verify(packagedApp(t)), []);
});

test('a missing build is reported rather than passing vacuously', () => {
  const problems = verify(path.join(os.tmpdir(), 'spritz-does-not-exist-' + Date.now(), 'win-unpacked'));
  assert.strictEqual(problems.length, 1);
  assert.match(problems[0].what, /no packaged app/);
  assert.match(problems[0].fix, /dist:win/);
});

test('every problem carries the command that fixes it', (t) => {
  const app = packagedApp(t, ({ remove }) => { remove('resources/bin'); remove('resources/app.asar.unpacked'); remove('resources/licenses'); remove('resources/receiver'); remove('resources/app.asar'); });
  const problems = verify(app);
  assert.ok(problems.length >= 8, JSON.stringify(problems.map((p) => p.what)));
  for (const p of problems) assert.ok(p.what && p.fix, 'what and fix: ' + JSON.stringify(p));
});

// ---- the program and its fuses ----

test('a package without Spritz.exe is refused', (t) => {
  refused(packagedApp(t, ({ remove }) => remove('Spritz.exe')), /Spritz\.exe is not in the package/);
});

// The Mac check asks the electron-fuses command, and skips the question without a word when the app is
// not a .app: pointed at a Windows build it said nothing about fuses at all. Here the wire is read from the
// executable, and an executable it cannot be read from is a problem, never a pass.
test('the Electron fuses are read from Spritz.exe itself', (t) => {
  const app = packagedApp(t);
  assert.deepStrictEqual(readFuses(path.join(app, 'Spritz.exe')), {
    RunAsNode: 'Disabled', EnableCookieEncryption: 'Disabled', EnableNodeOptionsEnvironmentVariable: 'Disabled', EnableNodeCliInspectArguments: 'Disabled',
    EnableEmbeddedAsarIntegrityValidation: 'Enabled', OnlyLoadAppFromAsar: 'Enabled', LoadBrowserProcessSpecificV8Snapshot: 'Disabled', GrantFileProtocolExtraPrivileges: 'Disabled'
  });
});

test('an executable with Electron\'s stock fuses is refused, naming each one', (t) => {
  const app = packagedApp(t, ({ write }) => write('Spritz.exe', makePe({ tail: fuseWire(STOCK) })));
  const w = whats(app);
  for (const [name, is, want] of [['RunAsNode', 'Enabled', 'Disabled'], ['EnableNodeOptionsEnvironmentVariable', 'Enabled', 'Disabled'], ['EnableNodeCliInspectArguments', 'Enabled', 'Disabled'],
    ['EnableEmbeddedAsarIntegrityValidation', 'Disabled', 'Enabled'], ['OnlyLoadAppFromAsar', 'Disabled', 'Enabled']]) {
    assert.ok(w.includes(`Electron fuse ${name} is ${is}, expected ${want}`), name + ' in ' + JSON.stringify(w));
  }
  assert.strictEqual(w.length, 5, 'and nothing else');
});

test('one fuse left on is enough', (t) => {
  const app = packagedApp(t, ({ write }) => write('Spritz.exe', makePe({ tail: fuseWire('10001100') })));
  assert.deepStrictEqual(whats(app), ['Electron fuse RunAsNode is Enabled, expected Disabled']);
});

test('an executable whose fuses cannot be read is refused, not skipped', (t) => {
  refused(packagedApp(t, ({ write }) => write('Spritz.exe', makePe())), /fuses of Spritz\.exe could not be read: it has no fuse marker/);
  // A wire too short to hold the fuses that matter says so for each of them.
  const short = packagedApp(t, ({ write }) => write('Spritz.exe', makePe({ tail: fuseWire('0000') })));
  refused(short, /Electron fuse OnlyLoadAppFromAsar is not in this executable, expected Enabled/);
  const future = packagedApp(t, ({ write }) => write('Spritz.exe', makePe({ tail: Buffer.concat([Buffer.from(SENTINEL, 'latin1'), Buffer.from([2, 8]), Buffer.from(HARDENED, 'latin1')]) })));
  refused(future, /fuses of Spritz\.exe could not be read: its fuse version is 2/);
});

// ---- built for this processor ----

test('a 32-bit or ARM program in an x64 package is refused', (t) => {
  refused(packagedApp(t, ({ write }) => write('resources/bin/ffmpeg.exe', makePe({ machine: 'x86', imports: ['KERNEL32.dll'] }))), /resources\/bin\/ffmpeg\.exe is built for x86, and the package is for x64/);
  refused(packagedApp(t, ({ write }) => write('resources/app.asar.unpacked/vendor/mpv/libmpv-2.dll', makePe({ machine: 'arm64' }))), /libmpv-2\.dll is built for arm64/);
  refused(packagedApp(t, ({ write }) => write('resources/app.asar.unpacked/native/mpv/build/Release/mpv_render.node', makePe({ machine: 'x86' }))), /mpv_render\.node is built for x86/);
  refused(packagedApp(t, ({ write }) => write('Spritz.exe', makePe({ machine: 'arm64', tail: fuseWire(HARDENED) }))), /Spritz\.exe is built for arm64/);
});

test('a file that only has a program\'s name is refused', (t) => {
  refused(packagedApp(t, ({ write }) => write('resources/bin/yt-dlp.exe', 'not a real binary')), /resources\/bin\/yt-dlp\.exe is not a Windows program/);
  refused(packagedApp(t, ({ write }) => write('resources/bin/ffprobe.exe', '')), /resources\/bin\/ffprobe\.exe is empty/);
  refused(packagedApp(t, ({ write }) => write('resources/app.asar.unpacked/native/mpv/build/Release/mpv_render.node', '')), /mpv_render\.node is empty/);
});

// ---- the media programs and their DLLs ----

test('a package missing a media program is refused', (t) => {
  for (const b of ['ffmpeg.exe', 'ffprobe.exe', 'yt-dlp.exe']) {
    assert.ok(whats(packagedApp(t, ({ remove }) => remove('resources/bin/' + b))).includes(b + ' is not in the package'), b);
  }
});

// FFmpeg's shared build is two small programs and seven large DLLs. Leave one DLL out and Windows refuses
// to start ffmpeg.exe at all, with a dialog nobody sees because Spritz started it.
test('a media program whose DLL was left out is refused, naming the DLL', (t) => {
  const w = whats(packagedApp(t, ({ remove }) => remove('resources/bin/avcodec-62.dll')));
  assert.ok(w.some((x) => /^resources\/bin\/ffmpeg\.exe needs avcodec-62\.dll, which is neither beside it nor part of Windows/.test(x)), JSON.stringify(w));
  assert.ok(w.some((x) => /^resources\/bin\/ffprobe\.exe needs avcodec-62\.dll/.test(x)));
});

test('a DLL that needs another DLL is followed too', (t) => {
  const w = whats(packagedApp(t, ({ remove }) => remove('resources/bin/avutil-60.dll')));
  assert.ok(w.some((x) => /^resources\/bin\/avcodec-62\.dll needs avutil-60\.dll/.test(x)), JSON.stringify(w));
});

test('a DLL beside the program is found whatever the case of its name', (t) => {
  const app = packagedApp(t, ({ write }) => write('resources/bin/ffprobe.exe', makePe({ imports: ['kernel32.DLL', 'AVCODEC-62.DLL', 'AvUtil-60.dll'] })));
  assert.deepStrictEqual(verify(app), []);
});

// The runtimes a build leans on without saying: they are on the PC that built it and on most others, put
// there by some other program, and absent from a fresh Windows.
test('a program that needs the Visual C++ or MinGW runtime from somewhere else is refused', (t) => {
  refused(packagedApp(t, ({ write }) => write('resources/bin/ffmpeg.exe', makePe({ imports: ['KERNEL32.dll', 'VCRUNTIME140.dll', 'MSVCP140.dll'] }))),
    /resources\/bin\/ffmpeg\.exe needs VCRUNTIME140\.dll, MSVCP140\.dll, which are neither beside it nor part of Windows/);
  refused(packagedApp(t, ({ write }) => write('resources/bin/avutil-60.dll', makePe({ imports: ['libwinpthread-1.dll'] }))), /avutil-60\.dll needs libwinpthread-1\.dll, which is neither/);
});

// ---- the addon and libmpv ----

test('a package missing the video addon is refused', (t) => {
  refused(packagedApp(t, ({ remove }) => remove('resources/app.asar.unpacked/native')), /mpv_render\.node is not in the package — the app would launch and play nothing/);
});

test('the addon may leave node.exe to whoever loads it, and nothing else', (t) => {
  assert.deepStrictEqual(verify(packagedApp(t)), [], 'node.exe is the addon\'s name for the program that loads it');
  const needy = packagedApp(t, ({ write }) => write('resources/app.asar.unpacked/native/mpv/build/Release/mpv_render.node', makePe({ imports: ['KERNEL32.dll', 'VCRUNTIME140.dll'], delayImports: ['node.exe'] })));
  refused(needy, /mpv_render\.node needs VCRUNTIME140\.dll/);
  // The same name is no excuse for a program that nothing loads into node.
  refused(packagedApp(t, ({ write }) => write('resources/bin/yt-dlp.exe', makePe({ delayImports: ['node.exe'] }))), /yt-dlp\.exe needs node\.exe/);
});

test('a package missing libmpv is refused', (t) => {
  refused(packagedApp(t, ({ remove }) => remove('resources/app.asar.unpacked/vendor/mpv')), /libmpv-2\.dll is not in the package .* the app would launch and play nothing/);
});

test('libmpv beside the addon, where the addon looks first, is accepted', (t) => {
  const app = packagedApp(t, ({ write, remove }) => {
    remove('resources/app.asar.unpacked/vendor/mpv');
    write('resources/app.asar.unpacked/native/mpv/build/Release/libmpv-2.dll', makePe({ imports: ['KERNEL32.dll'] }));
  });
  assert.deepStrictEqual(verify(app), []);
});

// A libmpv-2.dll built with Vulkan imports vulkan-1.dll; the one Spritz builds has none. Windows has none of its own:
// graphics drivers install it. Electron's copy sits beside Spritz.exe, where the addon's way of loading
// libmpv does not look, so the package carries a copy beside libmpv, and one without it is refused.
test('libmpv that needs the Vulkan loader is refused unless the loader is beside it', (t) => {
  const app = packagedApp(t, ({ remove }) => remove('resources/app.asar.unpacked/vendor/mpv/vulkan-1.dll'));
  assert.ok(fs.existsSync(path.join(app, 'vulkan-1.dll')), 'Electron\'s copy beside Spritz.exe is still there, and does not count');
  const problems = verify(app);
  assert.strictEqual(problems.length, 1, JSON.stringify(problems));
  assert.match(problems[0].what, /^resources\/app\.asar\.unpacked\/vendor\/mpv\/libmpv-2\.dll needs vulkan-1\.dll, which is neither beside it nor part of Windows/);
  assert.match(problems[0].fix, /win-after-pack\.js/);
});

test('the packaging step puts Electron\'s Vulkan loader beside libmpv, and the package then passes', (t) => {
  const app = packagedApp(t, ({ remove }) => remove('resources/app.asar.unpacked/vendor/mpv/vulkan-1.dll'));
  assert.deepStrictEqual(bundleVulkanLoader(app).copied, true);
  assert.deepStrictEqual(fs.readFileSync(path.join(app, 'resources', 'app.asar.unpacked', 'vendor', 'mpv', 'vulkan-1.dll')), fs.readFileSync(path.join(app, 'vulkan-1.dll')), 'the same file Electron ships');
  assert.deepStrictEqual(verify(app), []);
});

test('the packaging step copies nothing it has no reason to copy', (t) => {
  const loader = (app) => path.join(app, 'resources', 'app.asar.unpacked', 'vendor', 'mpv', 'vulkan-1.dll');
  const plain = packagedApp(t, ({ write, remove }) => { remove('resources/app.asar.unpacked/vendor/mpv/vulkan-1.dll'); write('resources/app.asar.unpacked/vendor/mpv/libmpv-2.dll', makePe({ imports: ['KERNEL32.dll'] })); });
  assert.match(bundleVulkanLoader(plain).why, /does not import it/);
  assert.ok(!fs.existsSync(loader(plain)));
  const noLib = packagedApp(t, ({ remove }) => remove('resources/app.asar.unpacked/vendor/mpv'));
  assert.deepStrictEqual(bundleVulkanLoader(noLib), { copied: false, why: 'libmpv-2.dll is not in the package' });
  const noSource = packagedApp(t, ({ remove }) => { remove('resources/app.asar.unpacked/vendor/mpv/vulkan-1.dll'); remove('vulkan-1.dll'); });
  assert.match(bundleVulkanLoader(noSource).why, /Electron has none/);
  refused(noSource, /libmpv-2\.dll needs vulkan-1\.dll/);       // and the check says so
  const junk = packagedApp(t, ({ write }) => write('resources/app.asar.unpacked/vendor/mpv/libmpv-2.dll', 'not a dll'));
  assert.strictEqual(bundleVulkanLoader(junk).copied, false);
});

// package.json names one afterPack hook, build/app-uuid.js, for every platform (test/app-uuid.test.js pins it).
test('the afterPack hook does the Windows step for a Windows build and nothing for Linux', async (t) => {
  const afterPack = require('../build/app-uuid');
  const app = packagedApp(t, ({ remove }) => remove('resources/app.asar.unpacked/vendor/mpv/vulkan-1.dll'));
  const loader = path.join(app, 'resources', 'app.asar.unpacked', 'vendor', 'mpv', 'vulkan-1.dll');
  const said = t.mock.method(console, 'log', () => {});   // the hook says what it did; keep it out of the test output
  await afterPack({ electronPlatformName: 'linux', appOutDir: app });
  assert.ok(!fs.existsSync(loader), 'untouched for another platform');
  await afterPack({ electronPlatformName: 'win32', appOutDir: app });
  assert.ok(fs.existsSync(loader));
  assert.match(said.mock.calls.map((c) => c.arguments.join(' ')).join('\n'), /vulkan-1\.dll copied beside libmpv-2\.dll/);
});

// ---- nothing from another system ----

// The packager copies what it finds. A Mac build of the same checkout leaves an AirPlay addon, a Now
// Playing addon and a folder of .dylib files exactly where the Windows build picks files up.
test('Mac files in a Windows package are refused', (t) => {
  const macho = Buffer.alloc(64); macho.writeUInt32LE(0xfeedfacf, 0);
  const app = packagedApp(t, ({ write }) => {
    write('resources/app.asar.unpacked/native/airplay/build/Release/airplay.node', macho);
    write('resources/app.asar.unpacked/native/mpv/build/Release/lib/libmpv.2.dylib', 'x');
    write('resources/bin/ffmpeg', macho);
    write('resources/bin/yt-dlp', '#!/opt/homebrew/bin/python\n');
  });
  const w = whats(app);
  assert.ok(w.includes('resources/app.asar.unpacked/native/airplay/build/Release/airplay.node is a Mac program, in a Windows package'), JSON.stringify(w));
  assert.ok(w.includes('resources/app.asar.unpacked/native/mpv/build/Release/lib/libmpv.2.dylib is a Mac library, in a Windows package'));
  assert.ok(w.includes('resources/bin/ffmpeg is a Mac program, in a Windows package'));
  assert.ok(w.includes('resources/bin/yt-dlp is a script for a Unix shell, in a Windows package'));
  assert.strictEqual(w.length, 4);
});

test('what npm packages bring for other systems is theirs to bring', (t) => {
  // bufferutil, utp-native and others ship a prebuilt addon for every system inside their own folders, in
  // the Mac package as much as in this one.
  const macho = Buffer.alloc(64); macho.writeUInt32LE(0xfeedfacf, 0);
  const app = packagedApp(t, ({ write }) => write('resources/app.asar.unpacked/node_modules/bufferutil/prebuilds/darwin-arm64/bufferutil.node', macho));
  assert.deepStrictEqual(verify(app), []);
});

// ---- what rides along ----

test('a package without the receiver installer, or with a stale one, is refused', (t) => {
  refused(packagedApp(t, ({ remove }) => remove('resources/receiver')), /Receiver \.ipk is not in the package \(resources\/receiver\)/);
  const stale = packagedApp(t, ({ write, remove }) => { remove('resources/receiver'); write('resources/receiver/com.spritz.receiver_0.0.1_all.ipk', 'ipk'); });
  refused(stale, new RegExp('is not version ' + RECEIVER.replace(/\./g, '\\.')));
});

test('a package without its licence files is refused, naming each missing one', (t) => {
  const w = whats(packagedApp(t, ({ remove }) => remove('resources/licenses')));
  for (const f of Object.keys(LICENSES)) assert.ok(w.some((x) => x.startsWith('resources/licenses/' + f + ' is not in the package')), f + ' ' + JSON.stringify(w));
});

test('the licence that came with the FFmpeg build has to be in a Windows package', (t) => {
  const w = whats(packagedApp(t, ({ remove }) => remove('resources/licenses/media-ffmpeg.txt')));
  assert.deepStrictEqual(w, ['resources/licenses/media-ffmpeg.txt is not in the package (the licence of the bundled FFmpeg)']);
});

test('an empty licence file, or one that is not what its name says, is refused', (t) => {
  const app = packagedApp(t, ({ write }) => { write('resources/licenses/npm-licenses.txt', ''); write('resources/licenses/LICENSE', 'All rights reserved'); write('resources/licenses/media-ffmpeg.txt', 'MIT'); });
  const w = whats(app);
  assert.ok(w.includes('resources/licenses/npm-licenses.txt is empty'), JSON.stringify(w));
  assert.ok(w.includes('resources/licenses/LICENSE does not look like the GPL'));
  assert.ok(w.includes('resources/licenses/media-ffmpeg.txt does not look like the GPL'));
});

test('a package whose app.asar is missing, or lacks an npm package the app needs, is refused', (t) => {
  refused(packagedApp(t, ({ remove }) => remove('resources/app.asar')), /app\.asar is not in the package/);
  const hollow = packagedApp(t, ({ app }) => writeAsar(path.join(app, 'resources', 'app.asar'), {
    'package.json': JSON.stringify({ name: 'spritz', dependencies: { webtorrent: '3' } }),
    'node_modules/webtorrent/package.json': JSON.stringify({ name: 'webtorrent', dependencies: { 'bittorrent-protocol': '4' } })
  }));
  refused(hollow, /1 npm package is missing from app\.asar: bittorrent-protocol \(needed by webtorrent\)/);
});

test('a package whose shaders are not unpacked is refused', (t) => {
  refused(packagedApp(t, ({ remove }) => remove('resources/app.asar.unpacked/vendor/shaders')), /Anime4K shaders are not unpacked/);
});

// On Windows path.relative answers with backslashes. The Mac preflight printed them, and two of its tests
// failed on the Windows runner for that alone; this check prints one spelling everywhere.
test('paths in the problems are written with forward slashes on every machine', (t) => {
  const app = packagedApp(t, ({ write, remove }) => { remove('resources/bin/avutil-60.dll'); write('resources/bin/ffprobe.exe', ''); });
  for (const w of whats(app)) assert.doesNotMatch(w, /\\/, w);
});
