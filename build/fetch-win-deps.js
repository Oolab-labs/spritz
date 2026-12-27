'use strict';

// Windows only. Fetches the programs a Windows build needs that are neither in git nor on npm, and puts
// them where the app and the packager look for them:
//
//   libmpv-2.dll                      → vendor/mpv/     (the native addon loads it from there)
//   ffmpeg.exe, ffprobe.exe + DLLs    → bin/            (src/main/bin-path.js; shipped as resources/bin)
//   yt-dlp.exe                        → bin/
//   their licence texts               → vendor/win-licenses/   (collected into the package's licences)
//
//   node build/fetch-win-deps.js              fetch what is missing, verifying every download
//   node build/fetch-win-deps.js --force      fetch again even if the files are there
//   node build/fetch-win-deps.js --discover   list the newest releases upstream (to move to a newer build)
//   node build/fetch-win-deps.js --hashes     download and print the SHA-256 of each archive, install nothing
//
// Every download is named by an exact URL and a SHA-256 in build/win-deps.json. A download whose hash
// differs is deleted and the script fails: these files become part of what is shipped to people, and a
// "latest" link or an unchecked download would let whatever is at the other end of the link into the app.
// To move to a newer build: --discover, put the new URL in win-deps.json, run --hashes, paste the hash.
//
// On macOS the same things come from Homebrew and the purpose-built ffmpeg (see docs/building.md): this script does
// nothing there.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const ROOT = path.join(__dirname, '..');
const DEPS = require('./win-deps.json');
const CACHE = path.join(ROOT, 'node_modules', '.cache', 'spritz-win-deps');
const args = new Set(process.argv.slice(2));

// What each archive must yield. `pick(dir)` gets the folder the archive was unpacked into and returns
// [from, to] pairs, `to` relative to the repository root. A missing file is an error, not a skip.
const PLAN = {
  libmpv: {
    done: ['vendor/mpv/libmpv-2.dll'],
    pick: (dir) => [[find(dir, /^libmpv-2\.dll$/i), 'vendor/mpv/libmpv-2.dll']]
  },
  ffmpeg: {
    done: ['bin/ffmpeg.exe', 'bin/ffprobe.exe'],
    pick: (dir) => {
      const exe = find(dir, /^ffmpeg\.exe$/i);
      const bin = path.dirname(exe);
      // The shared build keeps its libraries beside the programs; a static build has none. ffplay is not used.
      const pairs = fs.readdirSync(bin).filter((n) => /\.(exe|dll)$/i.test(n) && !/^ffplay\.exe$/i.test(n)).map((n) => [path.join(bin, n), 'bin/' + n]);
      if (!pairs.some(([, to]) => /ffprobe\.exe$/i.test(to))) throw new Error('the ffmpeg archive has no ffprobe.exe beside ffmpeg.exe');
      for (const name of ['LICENSE', 'LICENSE.txt', 'README.txt']) {
        const f = findOptional(dir, new RegExp('^' + name.replace('.', '\\.') + '$', 'i'));
        if (f) pairs.push([f, 'vendor/win-licenses/ffmpeg-' + name.replace(/\.txt$/i, '') + '.txt']);
      }
      return pairs;
    }
  },
  'yt-dlp': {
    done: ['bin/yt-dlp.exe'],
    single: 'bin/yt-dlp.exe' // not an archive: the download is the program
  }
};

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
function findOptional(dir, re) {
  // The shallowest match: an archive may carry the same file name again deeper down.
  return walk(dir).filter((p) => re.test(path.basename(p))).sort((a, b) => a.split(path.sep).length - b.split(path.sep).length)[0] || null;
}
function find(dir, re) {
  const f = findOptional(dir, re);
  if (!f) throw new Error('nothing matching ' + re + ' in the archive');
  return f;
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

// Windows' own tar.exe is bsdtar and reads both .zip and .7z; the `tar` on a Git Bash PATH is GNU tar and
// reads neither. 7-Zip is tried second, for machines whose tar.exe is too old for an archive.
function unpack(archive, into) {
  fs.mkdirSync(into, { recursive: true });
  const tries = [
    [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', archive, '-C', into]],
    ['7z', ['x', '-y', '-o' + into, archive]]
  ];
  const errors = [];
  for (const [cmd, a] of tries) {
    const r = spawnSync(cmd, a, { encoding: 'utf8', windowsHide: true });
    if (!r.error && r.status === 0) return;
    errors.push(cmd + ': ' + (r.error ? r.error.message : String(r.stderr || r.stdout).trim().split('\n').slice(-2).join(' ')));
    fs.rmSync(into, { recursive: true, force: true });
    fs.mkdirSync(into, { recursive: true });
  }
  throw new Error('could not unpack ' + path.basename(archive) + '\n  ' + errors.join('\n  '));
}

function place(pairs) {
  for (const [from, to] of pairs) {
    const dest = path.join(ROOT, to);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(from, dest);
  }
  return pairs.length;
}

async function install(name) {
  const plan = PLAN[name];
  if (!args.has('--force') && !args.has('--hashes') && plan.done.every((f) => fs.existsSync(path.join(ROOT, f))) && stampOf(name) === String(DEPS[name].sha256).toLowerCase()) {
    console.log(name + ' ' + (DEPS[name].version || '') + ': already in place');
    return;
  }
  const archive = await fetched(name);
  if (args.has('--hashes')) return;
  // The last build's files go first: a library it had and this one has not would be packaged with it.
  for (const f of (readStamps()[name] || {}).files || []) fs.rmSync(path.join(ROOT, f), { force: true });
  let pairs;
  if (plan.single) {
    place(pairs = [[archive, plan.single]]);
  } else {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-win-dep-'));
    try { unpack(archive, tmp); console.log(name + ': ' + place(pairs = plan.pick(tmp)) + ' files in place'); }
    finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }
  for (const f of plan.done) if (!fs.existsSync(path.join(ROOT, f))) throw new Error(name + ': ' + f + ' is still missing');
  writeStamp(name, pairs.map(([, to]) => to));
}

// Which build is in place, so that changing win-deps.json replaces the files instead of leaving the old ones.
const STAMPS = path.join(ROOT, 'vendor', 'win-deps.stamp.json');
function readStamps() { try { return JSON.parse(fs.readFileSync(STAMPS, 'utf8')) || {}; } catch (e) { return {}; } }
function stampOf(name) { return String((readStamps()[name] || {}).sha256 || ''); }
function writeStamp(name, files) {
  const all = readStamps();
  all[name] = { version: DEPS[name].version || '', url: DEPS[name].url, sha256: String(DEPS[name].sha256).toLowerCase(), files };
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
  for (const name of Object.keys(PLAN)) await install(name);
}

main().catch((e) => { console.error('fetch-win-deps: ' + (e && e.message || e)); process.exit(1); });
