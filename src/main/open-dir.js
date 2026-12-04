'use strict';

// The folder the Open dialog starts in. Since Electron 43, showOpenDialog without a defaultPath
// always opens in Downloads and macOS no longer restores the last folder, so Spritz remembers it:
// the folder of the first file picked, persisted in userData. A caller's own defaultPath wins.
// Failures degrade to "no memory" (Electron's Downloads default), never to an error.

const fs = require('fs');
const path = require('path');

function withDefaultPath(opts, dir) {
  const o = Object.assign({}, opts || {});
  if (!o.defaultPath && dir) o.defaultPath = dir;
  return o;
}

function isDir(p) {
  try { return fs.statSync(p).isDirectory(); } catch (e) { return false; }
}

function createOpenDir(file) {
  let dir = null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (parsed && typeof parsed.dir === 'string' && path.isAbsolute(parsed.dir) && isDir(parsed.dir)) dir = parsed.dir;
  } catch (e) {}
  return {
    get: () => dir,
    remember(res) {
      if (!res || res.canceled || !Array.isArray(res.filePaths) || typeof res.filePaths[0] !== 'string') return;
      const d = path.dirname(res.filePaths[0]);
      if (!path.isAbsolute(d) || d === dir) return;
      dir = d;
      try { fs.writeFileSync(file, JSON.stringify({ dir })); } catch (e) {}
    }
  };
}

module.exports = { withDefaultPath, createOpenDir };
