'use strict';

// Makes the corresponding-source file that a Windows release carries beside its installer: the source of every program
// in it that is under the GPL or LGPL, at the versions that were built, with the script that builds them.
//
//   node build/windows-source.js [output of build/windows-media/build.sh, vendor/win-media by default]
//
// Writes dist-source/Spritz-<version>-windows-corresponding-source.tar. It fetches yt-dlp's source (about 40 files) and
// needs `tar`. Run it on the media folder the installer was made from: it refuses one from another version of the script.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const { collect } = require('./yt-dlp-source');

const ROOT = path.join(__dirname, '..');
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const run = (cmd, args, cwd) => { const r = spawnSync(cmd, args, { cwd, stdio: 'inherit' }); if (r.status !== 0) throw new Error(cmd + ' failed'); };

async function main(media = path.join(ROOT, 'vendor', 'win-media')) {
  const deps = require('./win-deps.json');
  const { version } = require('../package.json');
  const made = fs.readFileSync(path.join(media, 'RECIPE'), 'utf8').trim();
  if (made !== sha256(path.join(ROOT, deps.media.recipe))) throw new Error(media + ' was built by another version of ' + deps.media.recipe);
  // The archive is what people get: the script in it has to be the one that made the programs.
  const packed = spawnSync('tar', ['-xJOf', path.join(media, 'sources.tar.xz'), 'build.sh']);
  if (packed.status !== 0 || crypto.createHash('sha256').update(packed.stdout).digest('hex') !== made) throw new Error('sources.tar.xz in ' + media + ' does not hold the script that made the programs: build them again in an empty folder');

  const name = `Spritz-${version}-windows-corresponding-source`;
  const top = path.join(ROOT, 'dist-source'), dir = path.join(top, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  for (const f of ['sources.tar.xz', 'SOURCES.txt', 'TOOLS.txt', 'SHA256SUMS']) fs.copyFileSync(path.join(media, f), path.join(dir, 'media', f));
  fs.copyFileSync(path.join(ROOT, deps.media.recipe), path.join(dir, 'media', 'build.sh'));
  const kept = path.join(ROOT, 'node_modules', '.cache', 'spritz-yt-dlp-source');
  await collect(kept);
  fs.mkdirSync(path.join(dir, 'yt-dlp'));
  for (const { file } of require('./yt-dlp-sources.json').files) fs.copyFileSync(path.join(kept, file), path.join(dir, 'yt-dlp', file));
  fs.writeFileSync(path.join(dir, 'README.md'), `# Spritz ${version} for Windows: corresponding source

Spritz is free software under the GNU GPL, version 3 or later. Its own source is https://github.com/Oolab-labs/spritz.
This file holds the source of the other GPL and LGPL programs in the Windows app, at the versions that are in it.

- \`media/\`: \`ffmpeg.exe\`, \`ffprobe.exe\` and \`libmpv-2.dll\`. \`sources.tar.xz\` is the source of each of them and of every
  library inside them, as fetched, before anything was built. \`SOURCES.txt\` names where each came from and its commit,
  \`build.sh\` is the script that built them, with every option, and \`TOOLS.txt\` the compiler it used.
  To build them again, on Ubuntu 24.04 with the packages the CI job \`windows-media\` lists: unpack \`sources.tar.xz\` into
  a folder and run \`build.sh <that folder> <output folder>\`. With an empty folder it downloads the sources instead.
  The compiler's runtime (MinGW-w64, and GCC's libgcc and libstdc++) is linked in as well and is not in the archive: it
  is Ubuntu's, at the versions in \`TOOLS.txt\`, and its source is in Ubuntu's packages of the same names.
- \`yt-dlp/\`: \`yt-dlp.exe\` ${deps['yt-dlp'].version}, which Spritz does not build or change. Here are yt-dlp, the Python it carries, and the
  packages and libraries in both, at the versions yt-dlp's own build names. How it is built is in yt-dlp's
  \`.github/workflows/build.yml\` and \`bundle/\`.

If something is missing, open an issue at https://github.com/Oolab-labs/spritz/issues and it will be provided at no charge.
`);
  const files = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort();
  fs.writeFileSync(path.join(dir, 'SHA256SUMS'), files.map((f) => `${sha256(path.join(dir, f))}  ${f.split(path.sep).join('/')}\n`).join(''));
  run('tar', ['-cf', name + '.tar', name], top);
  console.log(`dist-source/${name}.tar: ${files.length + 1} files, ${Math.round(fs.statSync(path.join(top, name + '.tar')).size / 1048576)} MB`);
}

if (require.main === module) main(process.argv[2] && path.resolve(process.argv[2])).catch((e) => { console.error('windows-source: ' + e.message); process.exit(1); });
