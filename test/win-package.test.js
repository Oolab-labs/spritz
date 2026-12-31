'use strict';

// What a Windows package is made from and how: package.json's `win` and `nsis` blocks, the scripts beside
// the Mac's, the Windows half of the licence collector, the CI job and what the documents say. Nothing here
// runs Windows; what was measured for real is said at the test it explains.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const pkg = JSON.parse(read('package.json'));
const { win, nsis, mac } = pkg.build;
const deps = JSON.parse(read('build/win-deps.json'));
const yml = read('.github/workflows/ci.yml');

// ---- package.json ----

test('the Windows target is an NSIS installer for x64, named so that nobody takes it for the Mac download', () => {
  assert.deepStrictEqual(win.target, [{ target: 'nsis', arch: ['x64'] }]);
  const name = nsis.artifactName.replace('${productName}', pkg.productName).replace('${version}', pkg.version).replace('${arch}', 'x64').replace('${ext}', 'exe');
  assert.strictEqual(name, 'Spritz-' + pkg.version + '-windows-x64-setup.exe');
  // Per user and without questions: no administrator prompt, and so no firewall rule either (see the README).
  assert.strictEqual(nsis.oneClick, true);
  assert.strictEqual(nsis.perMachine, false);
  assert.strictEqual(nsis.differentialPackage, false, 'nothing updates from it, as with dmg.writeUpdateInfo');
});

// Without an icon of its own electron-builder converts build/icon.icns, whose picture sits inside Apple's
// margin and comes out small on a taskbar. With the name given and the file missing, it stops instead.
test('the Windows icon is the one drawn for Windows', () => {
  assert.strictEqual(win.icon, 'build/icon.ico');
  assert.strictEqual(mac.icon, 'build/icon.icns');
});

// Measured with electron-builder 26.15.3: a platform block with `files` of its own makes that list the FIRST
// file set, and because it held only exclusions electron-builder put '**/*' in front of it. The whole
// project went into app.asar: tests, the README, and bin/ a second time (2,575 entries and 316 MB, against
// 2,024 and 33 MB without it). The shared `files` list is the only one; what must not ride along in a
// Windows package is refused by build/verify-package-win.js when it does.
test('no platform block has a `files` list of its own', () => {
  assert.ok(!('files' in win), 'build.win.files');
  assert.ok(!('files' in mac), 'build.mac.files');
  assert.ok(Array.isArray(pkg.build.files));
});

test('the shared lists carry what the Windows app needs, where it looks for it', () => {
  const { files, asarUnpack, extraResources } = pkg.build;
  // The addon, and libmpv-2.dll in vendor/mpv: the addon looks beside itself and then in <app>/vendor/mpv.
  assert.ok(files.includes('native/**/build/Release/*.node') && asarUnpack.includes('native/**/build/Release/**'));
  assert.ok(files.includes('vendor/mpv/**') && asarUnpack.includes('vendor/mpv/**'), 'native code cannot load a DLL from inside app.asar');
  assert.ok(asarUnpack.includes('vendor/shaders/**'));
  for (const [from, to] of [['bin', 'bin'], ['dist-receiver', 'receiver'], ['dist-licenses', 'licenses']]) {
    assert.ok(extraResources.some((r) => r.from === from && r.to === to), from + ' → resources/' + to);
  }
});

// The Mac package is built from the same lists. Windows' own build products are outside them: the icon is in
// build/, which electron-builder never copies, and the fetched licence files reach a package only through
// build/collect-licenses.js, which copies them on Windows alone.
test('nothing made only for Windows is named in the lists both packages are built from', () => {
  const named = [...pkg.build.files, ...pkg.build.asarUnpack, ...pkg.build.extraResources.map((r) => r.from)].filter((p) => !p.startsWith('!'));
  for (const p of named) assert.doesNotMatch(p, /win-licenses|win-deps|\.ico|\.exe|\.dll|^build\b/, p);
});

test('Windows gets the Mac\'s file types under class names of its own, without .ts', () => {
  const exts = (block) => block.fileAssociations.flatMap((a) => a.ext);
  // The installer writes the class name as the type of each extension, so "Video" would be a name that
  // another program may own; and `role` is a Mac word.
  for (const a of win.fileAssociations) {
    assert.match(a.name, /^Spritz\.[A-Za-z]+$/, a.name);
    assert.ok(a.description && !('role' in a));
  }
  assert.deepStrictEqual(exts(win).filter((e) => !exts(mac).includes(e)), [], 'nothing the Mac app does not open');
  // On a PC .ts is a TypeScript file far more often than a transport stream, and the installer makes Spritz
  // the program for every type it lists that nobody has chosen a program for.
  assert.deepStrictEqual(exts(mac).filter((e) => !exts(win).includes(e)), ['ts']);
  assert.ok(exts(win).includes('torrent') && exts(win).includes('mkv'));
});

// The Mac declares magnet: and spritz: in its Info.plist (build.mac.protocols). The NSIS target does not
// read `protocols` at all (in electron-builder 26 only the AppX, Linux and Mac targets do), so declaring
// them under `win` would look like a registration and be none. On Windows the app registers them itself.
test('the link types the Mac declares are registered on Windows by the app itself', () => {
  assert.ok(!('protocols' in win), 'a declaration the installer ignores');
  // main.js hands the registration to url-schemes.js, which decides what Windows gets (magnet: only where it is nobody's).
  const main = read('src/main/main.js') + read('src/main/url-schemes.js');
  const calls = [...main.matchAll(/setAsDefaultProtocolClient\(/g)].map((m) => main.slice(Math.max(0, m.index - 200), m.index + 200)).join('\n');
  assert.ok(calls.length > 0, 'the app registers protocols');
  for (const scheme of mac.protocols.flatMap((p) => p.schemes)) assert.match(calls, new RegExp("['\"]" + scheme + "['\"]"), scheme);
});

test('the afterPack hook is the one file for both platforms, and has a Windows step', () => {
  assert.strictEqual(pkg.build.afterPack, './build/app-uuid.js');
  assert.match(read('build/app-uuid.js'), /electronPlatformName === 'win32'\) return require\('\.\/win-after-pack'\)/);
});

// ---- scripts ----

test('the Windows scripts stand beside the Mac ones', () => {
  const s = pkg.scripts;
  assert.strictEqual(s['fetch:win'], 'node build/fetch-win-deps.js');
  assert.strictEqual(s['rebuild:win'], 'node build/rebuild-win.js');
  for (const f of ['build/fetch-win-deps.js', 'build/rebuild-win.js', 'build/render-win-icon.js', 'build/preflight-win.js', 'build/verify-package-win.js']) assert.ok(fs.existsSync(path.join(root, f)), f);
});

test('dist:win is the Mac\'s chain, step for step, with the Windows counterpart of each', () => {
  const macSteps = pkg.scripts.dist.split(' && ');
  const winSteps = pkg.scripts['dist:win'].split(' && ');
  const counterpart = {
    'node build/preflight-dist.js': 'node build/preflight-win.js',
    'electron-builder --mac --arm64': 'electron-builder --win --x64 --publish never -c.npmRebuild=false',
    'node build/verify-package.js': 'node build/verify-package-win.js'
  };
  const expected = macSteps.map((step) => counterpart[step] || step);
  // One step more: the icon is drawn, where the Mac's is committed. It has to exist before the inputs are checked.
  const drawn = winSteps.filter((step) => !expected.includes(step));
  assert.deepStrictEqual(drawn, ['electron build/render-win-icon.js']);
  assert.deepStrictEqual(winSteps.filter((step) => expected.includes(step)), expected, 'the same order');
  assert.ok(winSteps.indexOf(drawn[0]) < winSteps.indexOf('node build/preflight-win.js'));
});

// `npm test` sets its variable the way a Unix shell reads it; cmd.exe takes the variable's name for a
// program and runs no test. test:win reads the same value from a file, which works in any shell.
test('test:win runs the same tests with the same setting as test', () => {
  const posix = /^(\w+)=(\S+) (node --test.*)$/.exec(pkg.scripts.test);
  assert.ok(posix, 'the Mac\'s test script is VAR=value node --test …');
  const [, name, value, command] = posix;
  assert.strictEqual(pkg.scripts['test:win'], command.replace('node --test', 'node --env-file=test/test.env --test'));
  const settings = read('test/test.env').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  assert.deepStrictEqual(settings, [name + '=' + value]);
});

// ---- the licence files of the Windows downloads ----

const { windowsLicences } = require('../build/collect-licenses');

function licenceTree(t, fetched) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-winlic-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, 'dist-licenses');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'LICENSE'), 'GNU GENERAL PUBLIC LICENSE');
  if (fetched) {
    fs.mkdirSync(path.join(dir, 'vendor', 'win-licenses'), { recursive: true });
    for (const [name, text] of Object.entries(fetched)) fs.writeFileSync(path.join(dir, 'vendor', 'win-licenses', name), text);
  }
  return { dir, out };
}

test('on Windows the licence files of the programs go into the package unchanged', (t) => {
  const { dir, out } = licenceTree(t, { 'media-ffmpeg.txt': 'GNU GENERAL PUBLIC LICENSE\nVersion 3', 'yt-dlp-THIRD_PARTY_LICENSES.txt': 'mutagen' });
  const r = windowsLicences(dir, out, deps);
  assert.deepStrictEqual(r, { copied: ['media-ffmpeg.txt', 'yt-dlp-THIRD_PARTY_LICENSES.txt'], without: [] });
  assert.strictEqual(fs.readFileSync(path.join(out, 'media-ffmpeg.txt'), 'utf8'), 'GNU GENERAL PUBLIC LICENSE\nVersion 3');
  assert.strictEqual(fs.readFileSync(path.join(out, 'LICENSE'), 'utf8'), 'GNU GENERAL PUBLIC LICENSE', 'the texts collected before are left alone');
});

test('a program that has no licence file is named', (t) => {
  const { dir, out } = licenceTree(t, { 'media-ffmpeg.txt': 'GPL' });
  assert.deepStrictEqual(windowsLicences(dir, out, deps).without, ['yt-dlp']);
  const none = licenceTree(t, null);
  assert.deepStrictEqual(windowsLicences(none.dir, none.out, deps), { copied: [], without: ['media', 'yt-dlp'] });
});

test('a fetched file never replaces one of the texts every package carries', (t) => {
  const { dir, out } = licenceTree(t, { LICENSE: 'something else' });
  assert.throws(() => windowsLicences(dir, out, deps), /already collected/);
  assert.strictEqual(fs.readFileSync(path.join(out, 'LICENSE'), 'utf8'), 'GNU GENERAL PUBLIC LICENSE');
});

test('the Windows part of the licence collector runs on Windows only, and stops when a program has no licence file', () => {
  const src = read('build/collect-licenses.js');
  assert.match(src, /if \(platform !== 'win32'\) \{[\s\S]{0,200}return;/);
  assert.match(src, /win\.without\.length \|\| !win\.copied\.includes\('media-ffmpeg\.txt'\)\) \{[\s\S]{0,300}process\.exit\(1\)/);
});

// ---- the icon ----

const { ico, icoImages, SIZES } = require('../build/ico');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 7)]);

test('an icon file holds every size, 256 written as 0, and reads back as written', () => {
  assert.ok(SIZES.includes(256) && SIZES.includes(16));
  const file = ico(SIZES.map((size) => ({ size, png: PNG })));
  assert.deepStrictEqual([file.readUInt16LE(0), file.readUInt16LE(2), file.readUInt16LE(4)], [0, 1, SIZES.length]);
  assert.strictEqual(file[6 + 16 * SIZES.indexOf(256)], 0, 'a width of 256 does not fit a byte');
  assert.deepStrictEqual(icoImages(file), SIZES.map((size) => ({ width: size, height: size, png: true })));
});

test('what is not an icon file reads as none', () => {
  assert.strictEqual(icoImages(Buffer.from('icns')), null);
  assert.strictEqual(icoImages(Buffer.alloc(0)), null);
  const cut = ico([{ size: 256, png: PNG }]).subarray(0, 30);
  assert.strictEqual(icoImages(cut), null, 'an image that runs past the end of the file');
  assert.strictEqual(icoImages(null), null);
});

// The script that draws it waited for `require.main === module`. Started by Electron, require.main is
// Electron's own module: the test was never true, nothing was drawn, and Electron stayed open with no window
// (seen: it ran until killed). Run as CI runs it, the fixed script writes seven sizes and exits.
test('the icon script draws when Electron loads it, without asking whether it is the main module', () => {
  const src = read('build/render-win-icon.js');
  const code = src.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(code, /require\.main/);
  assert.match(code, /require\('\.\/ico'\)/);
  assert.match(code, /app\.whenReady\(\)\.then\(/);
  assert.match(code, /app\.quit\(\)/);
});

// ---- CI ----

const job = yml.slice(yml.indexOf('\n  windows-package:'));
const stepAt = (name) => { const i = job.indexOf('- name: ' + name + '\n'); assert.ok(i > 0, 'the windows-package job has a step named "' + name + '"'); return i; };

// windows-latest is whatever GitHub last moved it to. node-gyp finds Visual Studio by a list of the versions
// it knows, and stops at 2026: on an image with a newer one only, the addon does not build.
test('the Windows jobs run on named images', () => {
  const windows = yml.slice(yml.indexOf('\n  windows-check:'));
  assert.doesNotMatch(windows, /runs-on: windows-latest/);
  assert.match(job.slice(0, job.indexOf('steps:')), /runs-on: windows-2025-vs2026\n/);
});

test('the package steps come after the smoke test, in the order of dist:win', () => {
  const order = ['A film shows under the page', 'Package the TV receiver for the Windows app', 'Draw the Windows icon',
    'Collect the licences and check what goes into the Windows app', 'Stage the Windows app', 'Check what the Windows app contains',
    'Build the Windows installer', 'Keep the installer'].map(stepAt);
  assert.deepStrictEqual([...order].sort((a, b) => a - b), order);
  const collect = job.indexOf('node build/collect-licenses.js'), build = job.indexOf('npx electron-builder --win --x64 --dir');
  assert.ok(collect > 0 && collect < build, 'the licence files exist before the app is built');
  assert.ok(job.indexOf('node build/preflight-win.js') < build && job.indexOf('node build/check-torrent-runtime.js') < build);
  const verify = job.indexOf('node build/verify-package-win.js'), installer = job.indexOf('--prepackaged dist/win-unpacked');
  assert.ok(build < verify && verify < installer, 'the installer is made from the app that was checked');
});

test('the webOS CLI is installed by version in the Windows job', () => {
  const step = job.slice(stepAt('Package the TV receiver for the Windows app'), stepAt('Draw the Windows icon'));
  assert.match(step, /npm i -g @webos-tools\/cli@\d+\.\d+\.\d+\n/);
  assert.match(step, /shell: bash/, 'PowerShell reads the @ of a scoped package name as its own operator');
});

test('the installer is kept under a name that says nobody has tried it', () => {
  const step = job.slice(stepAt('Keep the installer'));
  assert.match(step, /uses: actions\/upload-artifact@v4/);
  assert.match(step, /name: \S*untested\S*development\S*/i);
  assert.match(step, /path: dist\/\*-setup\.exe/);
  assert.match(step, /if-no-files-found: error/);
});

// test/ci-workflow.test.js finds the Mac's step by the first step of that name, and the Mac job by the
// first job called package.
test('the Windows job does not shadow what the Mac job\'s tests look for', () => {
  const first = yml.indexOf('- name: Stage the app and verify its contents');
  assert.ok(first > 0 && first < yml.indexOf('\n  windows-check:'));
  assert.strictEqual(yml.indexOf('- name: Stage the app and verify its contents', first + 1), -1);
  assert.ok(yml.indexOf('\n  package:') < yml.indexOf('\n  windows-check:') && yml.indexOf('\n  windows-check:') < yml.indexOf('\n  windows-package:'));
});

// ---- housekeeping and documents ----

test('what a Windows build generates is not committed', () => {
  const ignored = read('.gitignore').split('\n').map((l) => l.trim());
  for (const p of ['build/icon.ico', 'vendor/win-licenses/', 'vendor/win-media/', 'vendor/win-deps.stamp.json', 'vendor/mpv/', 'bin/', 'dist/']) assert.ok(ignored.includes(p), p);
});

// The notices travel inside the package. They are held to what is really built and downloaded.
test('the notices name every part of the Windows programs, and where the source is', () => {
  const notices = read('THIRD_PARTY_NOTICES.md');
  const section = notices.slice(notices.indexOf('\n## 6. The Windows build'), notices.indexOf('\n## GPL source offer'));
  const script = read(deps.media.recipe);
  const parts = [...script.matchAll(/^get (\S+) (https\S+) ([0-9a-f]{40})/gm)];
  assert.ok(parts.length > 15, 'the parts, read from the script');
  for (const [, name, url, commit] of parts) {
    assert.ok(section.split('\n').some((l) => l.startsWith('| ' + name + ' |') && l.includes(url) && l.includes(commit.slice(0, 12))), name);
    assert.match(script, new RegExp('^(.*; )?part ' + name + ' ', 'm'), name + ': its licence is collected');
  }
  for (const said of [deps['yt-dlp'].url, deps['yt-dlp'].sha256, deps['yt-dlp'].version]) assert.ok(section.includes(said), said);
  assert.match(section, /A Windows beta has been published since 2\.0\.0-rc\.22/);
  assert.doesNotMatch(section, /No Windows build of Spritz has been released|none has been published/);
  assert.match(section, /windows-corresponding-source\.tar/);
  const sources = JSON.parse(read('build/yt-dlp-sources.json'));
  assert.strictEqual(sources['yt-dlp'], deps['yt-dlp'].version, 'the source list is for the yt-dlp that is shipped');
  for (const f of sources.files) { assert.match(f.url, /^https:\/\//); assert.match(f.sha256, /^[0-9a-f]{64}$/); }
  assert.ok(sources.files.some((f) => f.file.startsWith('python-mutagen-')), 'the GPL package in yt-dlp.exe');
});

test('the Windows page says what the Windows beta is and is not, and the README says how to install it', () => {
  const readme = read('README.md'), page = read('docs/windows.md');
  assert.match(page, /The Windows version is a beta/);
  for (const said of ['AirPlay', 'media keys', 'Windows Firewall', 'private networks', 'Cast to a real TV from Windows', 'npm run fetch:win', 'npm run rebuild:win', 'npm start', 'npm run test:win', 'Visual Studio']) {
    assert.ok(page.includes(said), said);
  }
  assert.match(readme, /\(\.\/docs\/windows\.md\)/);
  // The README's Windows part names what Windows itself shows, as the download page does (test/site-downloads.test.js).
  const windows = readme.slice(readme.indexOf('### On Windows (beta)'), readme.indexOf('## Watch something on your TV'));
  for (const said of ['64-bit Windows 10 or 11', 'Windows protected your PC', 'More info', 'Run anyway', 'private networks', 'Uninstall']) {
    assert.ok(windows.includes(said), said);
  }
  assert.match(page, /\(\.\.\/README\.md#on-windows-beta\)/, 'the Windows page sends people to those steps');
});
