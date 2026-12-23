'use strict';

// Build every native addon against this checkout's Electron headers for the selected Mac architecture.
// Apple Silicon remains the default; Intel builds opt in with SPRITZ_ARCH=x64.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const arch = process.env.SPRITZ_ARCH || 'arm64';
if (!['arm64', 'x64'].includes(arch)) {
  console.error(`Unsupported SPRITZ_ARCH: ${arch} (use arm64 or x64)`);
  process.exit(1);
}
const mpvPrefix = process.env.SPRITZ_MPV_PREFIX || (arch === 'x64' ? '/opt/local' : '/opt/homebrew/opt/mpv');
const electronVersion = require('electron/package.json').version;
const root = path.join(__dirname, '..');
const nativeRoot = path.join(root, 'native');
const modules = fs.readdirSync(nativeRoot, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();

for (const name of modules) {
  const cwd = path.join(nativeRoot, name);
  console.log(`\n[rebuild] ${name} — Electron ${electronVersion}, ${arch}`);
  const result = spawnSync('npx', ['node-gyp', 'rebuild', `--target=${electronVersion}`, `--arch=${arch}`, '--dist-url=https://electronjs.org/headers'], {
    cwd, env: { ...process.env, SPRITZ_ARCH: arch, SPRITZ_MPV_PREFIX: mpvPrefix }, stdio: 'inherit'
  });
  if (result.error) { console.error(result.error.message); process.exit(1); }
  if (result.status !== 0) process.exit(result.status || 1);
}
