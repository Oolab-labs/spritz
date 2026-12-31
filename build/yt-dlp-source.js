'use strict';

// The source of yt-dlp.exe, for the Windows release's corresponding-source file.
//
// yt-dlp itself is public domain, but its standalone program has GPL parts inside (mutagen), so the whole program is
// under the GPL, version 3 or later, and whoever passes it on has to offer its source. yt-dlp names what it is built
// from by version and hash, so the list can be exact: build/yt-dlp-sources.json holds each address and SHA-256.
//
//   node build/yt-dlp-source.js <folder>     download everything on the list into <folder>, checked
//   node build/yt-dlp-source.js --pin        write the list again, for the yt-dlp named in build/win-deps.json
//
// After --pin, read the difference: the versions of Python and of the parts inside it are looked for in the program.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const LIST = path.join(__dirname, 'yt-dlp-sources.json');
const PIN = require('./win-deps.json')['yt-dlp'];
const raw = (repo, ref, file) => `https://raw.githubusercontent.com/${repo}/${ref}/${file}`;
const tarball = (repo, ref) => `https://codeload.github.com/${repo}/tar.gz/${ref}`;
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

async function get(url) {
  for (let n = 1; ; n++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'spritz-build' } });
      if (!res.ok) throw new Error('answered ' + res.status);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) { if (n === 4) throw new Error(url + ': ' + e.message); }
    await new Promise((r) => setTimeout(r, n * 3000));
  }
}
const text = async (url) => (await get(url)).toString('utf8');
const only = (s, re, what) => { const m = s.match(re); if (!m) throw new Error('cannot find ' + what); return m[1]; };

// The version of Python in a program made by PyInstaller, read from python3xx.dll inside it.
function pythonVersion(exe) {
  const at = exe.lastIndexOf(Buffer.from('4d45490c0b0a0b0e', 'hex'));
  const length = exe.readUInt32BE(at + 8), toc = exe.readUInt32BE(at + 12), tocLength = exe.readUInt32BE(at + 16);
  const start = at + 88 - length;
  for (let p = start + toc; p < start + toc + tocLength; p += exe.readUInt32BE(p)) {
    const name = exe.subarray(p + 18, p + exe.readUInt32BE(p)).toString('latin1').replace(/\0+$/, '');
    if (!/^python3\d+\.dll$/.test(name)) continue;
    const from = start + exe.readUInt32BE(p + 4);
    const data = exe.subarray(from, from + exe.readUInt32BE(p + 8));
    const dll = (exe[p + 16] ? zlib.inflateSync(data) : data).toString('latin1');
    const minor = name.slice(7, -4);
    return only(dll, new RegExp('\\b(3\\.' + minor + '\\.\\d+)\\b'), 'the version of ' + name);
  }
  throw new Error('no Python in yt-dlp.exe');
}

async function pin() {
  const list = [];
  const add = async (name, url, known) => {
    const hash = sha256(await get(url));
    if (known && !known.includes(hash)) throw new Error(url + ' is not a file yt-dlp was built from');
    list.push({ file: name, url, sha256: hash });
    console.log(name);
  };
  const exe = await get(PIN.url);
  if (sha256(exe) !== PIN.sha256) throw new Error('yt-dlp.exe is not the one in win-deps.json');
  const tag = PIN.version;
  await add(`yt-dlp-${tag}.tar.gz`, tarball('yt-dlp/yt-dlp', 'refs/tags/' + tag));

  // The Python packages, by the hashes in yt-dlp's own lists. Each hash is of the wheel or of the source.
  const lists = await Promise.all(['curl-cffi', 'win-x64-pyinstaller'].map((n) => text(raw('yt-dlp/yt-dlp', tag, `bundle/requirements/${n}.txt`))));
  const skip = /implementation_name != 'cpython'|sys_platform == 'darwin'/;
  for (const block of lists.join('\n').split(/\n(?=[a-z])/)) {
    const m = block.match(/^([\w.-]+)==([\w.]+)(.*)/);
    if (!m || (skip.test(m[3]) && !/ or /.test(m[3]))) continue;
    const { urls } = JSON.parse(await text(`https://pypi.org/pypi/${m[1]}/${m[2]}/json`));
    const source = urls.find((u) => u.packagetype === 'sdist');
    if (!source) throw new Error(m[1] + ' has no source on PyPI');
    await add('python-' + source.filename, source.url, block);
  }
  // yt_dlp_ejs carries two JavaScript packages, compiled into its own script: their source is not in its own.
  const ejs = only(lists.join('\n'), /^yt-dlp-ejs==([\w.]+)/m, 'the version of yt_dlp_ejs');
  const js = JSON.parse(await text(raw('yt-dlp/ejs', ejs, 'package.json'))).dependencies;
  for (const [name, version] of Object.entries(js)) {
    const repo = { astring: 'davidbonnet/astring', meriyah: 'meriyah/meriyah' }[name];
    if (!repo) throw new Error('yt_dlp_ejs has a new dependency: ' + name);
    await add(`js-${name}-${version}.tar.gz`, tarball(repo, 'refs/tags/v' + version));
  }
  const [, builds, pyinstaller] = lists[1].match(/Pyinstaller-Builds\/releases\/download\/([\d.]+)\/pyinstaller-([\d.]+)-py3/);
  await add(`pyinstaller-${pyinstaller}.tar.gz`, tarball('pyinstaller/pyinstaller', 'refs/tags/v' + pyinstaller));
  await add(`pyinstaller-builds-${builds}.tar.gz`, tarball('yt-dlp/Pyinstaller-Builds', 'refs/tags/' + builds));

  // Python and the libraries its Windows build is made with.
  const python = pythonVersion(exe);
  await add(`cpython-${python}.tar.gz`, tarball('python/cpython', 'refs/tags/v' + python));
  const externals = await text(raw('python/cpython', 'v' + python, 'PCbuild/get_externals.bat'));
  for (const [, lib] of externals.matchAll(/set libraries=%libraries%\s+(\S+)/g)) {
    if (!/^(tcl|tk)-/.test(lib)) await add(`cpython-deps-${lib}.tar.gz`, tarball('python/cpython-source-deps', 'refs/tags/' + lib)); // no Tk in yt-dlp
  }

  // curl_cffi's own library, curl-impersonate, and what that is made with.
  const cffi = only(lists[0], /curl-cffi==([\w.]+)/, 'the version of curl_cffi');
  const imp = only(await text(raw('lexiforest/curl_cffi', 'v' + cffi, 'scripts/build.py')), /__version__ = "([\d.]+)"/, 'the version of curl-impersonate');
  await add(`curl-impersonate-${imp}.tar.gz`, tarball('lexiforest/curl-impersonate', 'refs/tags/v' + imp));
  const cmake = await text(raw('lexiforest/curl-impersonate', 'v' + imp, 'CMakeLists.txt'));
  const vars = Object.fromEntries([...cmake.matchAll(/^set\((\w+(?:_VERSION|_COMMIT)) "([^"]+)"/gm)].map((m) => [m[1], m[2]]));
  for (const [, lib, url] of cmake.matchAll(/^set\((\w+)_URL "([^"]+)"/gm)) {
    const full = url.replace(/\$\{(\w+)\}/g, (_, v) => vars[v] || (() => { throw new Error('no ' + v + ' in curl-impersonate'); })());
    await add(`curl-impersonate-deps-${lib.toLowerCase()}-${vars[lib + '_VERSION'] || vars[lib + '_COMMIT']}${full.match(/\.(tar\.\w+|zip)$/)[0]}`, full);
  }
  fs.writeFileSync(LIST, JSON.stringify({ 'yt-dlp': tag, python, files: list }, null, 2) + '\n');
}

async function collect(folder) {
  const list = JSON.parse(fs.readFileSync(LIST, 'utf8'));
  if (list['yt-dlp'] !== PIN.version) throw new Error(`the list is for yt-dlp ${list['yt-dlp']}, and win-deps.json names ${PIN.version}: run node build/yt-dlp-source.js --pin`);
  fs.mkdirSync(folder, { recursive: true });
  for (const { file, url, sha256: want } of list.files) {
    const dest = path.join(folder, file);
    if (fs.existsSync(dest) && sha256(fs.readFileSync(dest)) === want) continue;
    const data = await get(url);
    if (sha256(data) !== want) throw new Error(url + ' is not the file on the list');
    fs.writeFileSync(dest, data);
  }
  console.log(`${list.files.length} source files of yt-dlp ${list['yt-dlp']} in ${folder}`);
}

if (require.main === module) {
  const arg = process.argv[2];
  if (!arg) { console.error('usage: node build/yt-dlp-source.js <folder> | --pin'); process.exit(2); }
  (arg === '--pin' ? pin() : collect(path.resolve(arg))).catch((e) => { console.error('yt-dlp-source: ' + e.message); process.exit(1); });
}
module.exports = { pythonVersion, collect };
