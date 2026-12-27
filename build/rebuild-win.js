'use strict';

// Windows: build the native video addon (native/mpv) against Electron's headers.
//   node build/rebuild-win.js
// The Mac has `npm run rebuild`, a shell loop over all three addons; the other two (AirPlay, Now Playing)
// are macOS frameworks and are not built here. Needs the Visual Studio C++ build tools that node-gyp asks for.
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const electronVersion = require(path.join(root, 'node_modules', 'electron', 'package.json')).version;
const arch = process.env.npm_config_arch || process.arch;
const gyp = path.join(root, 'node_modules', 'node-gyp', 'bin', 'node-gyp.js');

const r = spawnSync(process.execPath, [gyp, 'rebuild', '--target=' + electronVersion, '--arch=' + arch, '--dist-url=https://electronjs.org/headers'],
  { cwd: path.join(root, 'native', 'mpv'), stdio: 'inherit' });
if (r.error) { console.error('rebuild-win: ' + r.error.message); process.exit(1); }
process.exit(r.status == null ? 1 : r.status);
