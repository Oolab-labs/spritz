'use strict';

// Windows only. Puts the programs a Windows build needs that are neither in git nor on npm where the app and
// the packager look for them:
//
//   libmpv-2.dll                      → vendor/mpv/     (the native addon loads it from there)
//   ffmpeg.exe, ffprobe.exe           → bin/            (src/main/bin-path.js; shipped as resources/bin)
//   yt-dlp.exe                        → bin/
//   their licence texts               → vendor/win-licenses/   (collected into the package's licences)
//
//   node build/fetch-win-deps.js              put in place what is missing, verifying everything
//   node build/fetch-win-deps.js --force      again, even if the files are there
//   node build/fetch-win-deps.js --discover   list yt-dlp's newest releases (to move to a newer one)
//   node build/fetch-win-deps.js --hashes     download and print the SHA-256 of yt-dlp.exe and its licence files, install nothing
//
// ffmpeg and libmpv are our own build, because whoever passes them on has to offer their exact source, and the
// ready-made ones do not say what theirs is. build/windows-media/build.sh makes them, on Linux; its output folder
// goes to vendor/win-media/ (docs/windows.md). It names the script it was made by, and one made by another version
// of the script is refused.
//
// yt-dlp is named by an exact URL and a SHA-256 in build/win-deps.json. A download whose hash differs is deleted
// and the script fails: these files become part of what is shipped to people, and a "latest" link or an unchecked
// download would let whatever is at the other end of the link into the app. To move to a newer one: --discover, put
// the new addresses in win-deps.json, run --hashes, paste the hashes, and run node build/yt-dlp-source.js --pin.
//
// On macOS the same things come from Homebrew and the purpose-built ffmpeg (see docs/building.md): this script does
// nothing there.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const ROOT = path.join(__dirname, '..');
const DEPS = require('./win-deps.json');
const CACHE = path.join(ROOT, 'node_modules', '.cache', 'spritz-win-deps');
const args = new Set(process.argv.slice(2));

const MEDIA = path.join(ROOT, 'vendor', 'win-media');
const PROGRAMS = { 'ffmpeg.exe': 'bin/ffmpeg.exe', 'ffprobe.exe': 'bin/ffprobe.exe', 'libmpv-2.dll': 'vendor/mpv/libmpv-2.dll' };

// What the script that builds the media programs is now: its output carries the same number in RECIPE.
const recipe = () => sha256(path.join(ROOT, DEPS.media.recipe));

function sha256(file) {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.allocUnsafe(1 << 20);
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0;) h.update(buf.subarray(0, n));
  } finally { fs.closeSync(fd); }
  return h.digest('hex');
}

async function download(url, file) {
  const res = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'spritz-build' } });
  if (!res.ok || !res.body) throw new Error('GET ' + url + ' answered ' + res.status);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const part = file + '.part';
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(part));
  fs.renameSync(part, file);
}

// The archive for one dependency, verified. Kept in the cache under its hash, so a second run downloads nothing.
async function fetched(name) {
  const dep = DEPS[name];
  if (!dep || !/^https:\/\//.test(dep.url || '')) throw new Error('build/win-deps.json has no https url for ' + name);
  const want = String(dep.sha256 || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(want) && !args.has('--hashes')) throw new Error('build/win-deps.json has no sha256 for ' + name + ': run with --hashes and paste it in');
  const file = path.join(CACHE, name + '-' + (want || 'unverified') + path.extname(new URL(dep.url).pathname));
  if (args.has('--hashes')) { // moving a pin: the hash in the file is still the old build's, so nothing on this disk will do
    const fresh = path.join(CACHE, name + '-unverified' + path.extname(new URL(dep.url).pathname));
    console.log('fetching ' + name + ' ' + (dep.version || '') + ' from ' + dep.url);
    await download(dep.url, fresh);
    console.log(name + ' sha256 ' + sha256(fresh) + ' (' + fs.statSync(fresh).size + ' bytes)');
    return fresh;
  }
  if (!fs.existsSync(file) || sha256(file) !== want) {
    console.log('fetching ' + name + ' ' + (dep.version || '') + ' from ' + dep.url);
    await download(dep.url, file);
  }
  const got = sha256(file);
  if (got !== want) {
    fs.rmSync(file, { force: true });
    throw new Error(name + ': the download does not match build/win-deps.json\n  wanted ' + want + '\n  got    ' + got + '\n  from   ' + dep.url);
  }
  return file;
}

function place(pairs) {
  for (const [from, to] of pairs) {
    const dest = path.join(ROOT, to);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(from, dest);
  }
  return pairs.length;
}

// The last build's files go first: a library it had and this one has not would be packaged with it.
function replace(name, stamp, pairs) {
  for (const f of (readStamps()[name] || {}).files || []) fs.rmSync(path.join(ROOT, f), { force: true });
  console.log(name + ': ' + place(pairs) + ' files in place');
  writeStamp(name, stamp, pairs.map(([, to]) => to));
}
// What an earlier version of this script put there under a name that is no longer in win-deps.json: it was once
// somebody else's FFmpeg, with DLLs of its own, and everything in bin/ is packaged.
function removeRetired() {
  const all = readStamps();
  for (const name of Object.keys(all).filter((n) => !DEPS[n])) {
    for (const f of all[name].files || []) fs.rmSync(path.join(ROOT, f), { force: true });
    console.log(name + ': no longer used, removed');
    delete all[name];
    fs.writeFileSync(STAMPS, JSON.stringify(all, null, 2) + '\n');
  }
}
const inPlace = (name, id, files) => !args.has('--force') && stampOf(name) === id && files.every((f) => fs.existsSync(path.join(ROOT, f)));

// The programs' own hashes, as build.sh wrote them: { 'ffmpeg.exe': '…' }.
function mediaHashes() {
  const lines = fs.readFileSync(path.join(MEDIA, 'SHA256SUMS'), 'utf8').trim().split('\n').map((l) => l.trim().split(/\s+\*?/));
  return Object.fromEntries(lines.map(([hash, name]) => [name, hash]));
}

function installMedia() {
  const want = recipe();
  // The same script can have been run again since: with vendor/win-media there, its programs are the ones that count.
  let hashes = null;
  try { hashes = mediaHashes(); } catch (e) { /* the folder is only needed to put them in place */ }
  const have = (readStamps().media || {}).programs || {};
  const same = !hashes || Object.entries(PROGRAMS).every(([n, to]) => have[to] === hashes[n]);
  if (same && inPlace('media', want, Object.values(PROGRAMS))) { console.log('media: already in place'); return; }
  let made = null;
  try { made = fs.readFileSync(path.join(MEDIA, 'RECIPE'), 'utf8').trim(); } catch (e) { /* not there */ }
  if (made !== want) {
    throw new Error((made ? 'vendor/win-media was built by another version of ' : 'vendor/win-media is missing: it is what is built by ') + DEPS.media.recipe +
      '.\n  Take the windows-media artifact of a CI run for this source, or run the script on Linux or in WSL, and put its output there (docs/windows.md)');
  }
  const licences = fs.readdirSync(path.join(MEDIA, 'licenses')).filter((n) => /^media-.*\.txt$/.test(n));
  if (!licences.length) throw new Error('vendor/win-media has no licence files');
  for (const n of Object.keys(PROGRAMS)) if (!hashes || sha256(path.join(MEDIA, n)) !== hashes[n]) throw new Error('vendor/win-media/' + n + ' is not the file its SHA256SUMS names');
  replace('media', { recipe: want, programs: Object.fromEntries(Object.entries(PROGRAMS).map(([n, to]) => [to, hashes[n]])) }, [
    ...Object.entries(PROGRAMS).map(([n, to]) => [path.join(MEDIA, n), to]),
    ...licences.map((n) => [path.join(MEDIA, 'licenses', n), 'vendor/win-licenses/' + n])
  ]);
}

async function installYtDlp() {
  const dep = DEPS['yt-dlp'];
  const files = ['bin/yt-dlp.exe', ...dep.licences.map((l) => 'vendor/win-licenses/' + l.as)];
  if (args.has('--hashes')) {
    await fetched('yt-dlp');
    for (const l of dep.licences) { const file = path.join(CACHE, 'licence-unverified.txt'); await download(l.url, file); console.log(l.as + ' sha256 ' + sha256(file)); }
    return;
  }
  if (inPlace('yt-dlp', dep.sha256, files)) { console.log('yt-dlp ' + dep.version + ': already in place'); return; }
  const pairs = [[await fetched('yt-dlp'), files[0]]];
  for (const l of dep.licences) {
    const file = path.join(CACHE, l.sha256 + '.txt');
    if (!fs.existsSync(file) || sha256(file) !== l.sha256) await download(l.url, file);
    const got = sha256(file);
    if (got !== l.sha256) { fs.rmSync(file, { force: true }); throw new Error(l.url + ' does not match build/win-deps.json\n  wanted ' + l.sha256 + '\n  got    ' + got); }
    pairs.push([file, 'vendor/win-licenses/' + l.as]);
  }
  replace('yt-dlp', { sha256: dep.sha256 }, pairs);
}

// Which build is in place, so that changing win-deps.json replaces the files instead of leaving the old ones.
const STAMPS = path.join(ROOT, 'vendor', 'win-deps.stamp.json');
function readStamps() { try { return JSON.parse(fs.readFileSync(STAMPS, 'utf8')) || {}; } catch (e) { return {}; } }
function stampOf(name) { const s = readStamps()[name] || {}; return String(s.recipe || s.sha256 || ''); }
function writeStamp(name, stamp, files) {
  const all = readStamps();
  all[name] = { version: DEPS[name].version || '', ...stamp, files };
  fs.mkdirSync(path.dirname(STAMPS), { recursive: true });
  fs.writeFileSync(STAMPS, JSON.stringify(all, null, 2) + '\n');
}

// The newest releases of each upstream, with their files: read by a person choosing what to pin next.
async function discover() {
  const headers = { 'user-agent': 'spritz-build', accept: 'application/vnd.github+json' };
  if (process.env.GITHUB_TOKEN) headers.authorization = 'Bearer ' + process.env.GITHUB_TOKEN;
  for (const [name, dep] of Object.entries(DEPS)) {
    if (!dep.repo) continue;
    const res = await fetch('https://api.github.com/repos/' + dep.repo + '/releases?per_page=3', { headers });
    if (!res.ok) { console.log(name + ': ' + dep.repo + ' answered ' + res.status); continue; }
    for (const rel of await res.json()) {
      console.log('\n' + name + '  ' + dep.repo + '  ' + rel.tag_name + '  ' + rel.published_at + (rel.prerelease ? '  (prerelease)' : ''));
      const want = dep.asset ? new RegExp(dep.asset) : null;
      for (const a of rel.assets || []) if (!want || want.test(a.name)) console.log('  ' + a.browser_download_url + '  ' + a.size + ' bytes' + (a.digest ? '  ' + a.digest : ''));
    }
  }
}

async function main() {
  if (args.has('--discover')) return discover();
  if (process.platform !== 'win32' && !args.has('--hashes')) { console.log('fetch-win-deps: nothing to do on ' + process.platform); return; }
  if (!args.has('--hashes')) { removeRetired(); installMedia(); }
  await installYtDlp();
}

main().catch((e) => { console.error('fetch-win-deps: ' + (e && e.message || e)); process.exit(1); });
