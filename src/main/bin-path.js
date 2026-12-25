'use strict';

// External helper binaries (yt-dlp/ffmpeg/ffprobe).
//
// Packaged: ONLY the bundled copy (macOS: Contents/Resources/bin; Windows: resources\bin). Falling back
// to /opt/homebrew made a package with a missing or broken bundled binary work perfectly on the build
// machine and fail everywhere else — the one place it could have been noticed was the one place it was
// hidden. A missing bundled binary now fails at spawn with ENOENT naming the bundled path.
//
// Development (`electron .`, or plain node under test):
//   macOS    a GUI app's PATH won't find Homebrew, so probe bundled-if-any, then Homebrew/system, then the
//            bare name.
//   Windows  bundled-if-any, then the checkout's own bin\ (where build/fetch-win-deps.js puts them), then the
//            bare name, which Windows resolves through PATH.
// On Windows the programs are name.exe. Callers keep asking for 'ffmpeg'.
const fs = require('fs');
const path = require('path');

function isPackaged(proc) {
  return !!(proc.versions && proc.versions.electron) && !proc.defaultApp;
}

// `platform` and `devRoot` are parameters so that both platforms' rules can be tested on either.
function resolveBin(name, { packaged, resourcesPath, exists, platform = process.platform, devRoot } = {}) {
  const win = platform === 'win32';
  const p = win ? path.win32 : path.posix;
  const file = win ? name + '.exe' : name;
  const bundled = resourcesPath ? p.join(resourcesPath, 'bin', file) : null;
  if (packaged && bundled) return bundled;
  const candidates = win
    ? [bundled, devRoot ? p.join(devRoot, 'bin', file) : null]
    : [bundled, '/opt/homebrew/bin/' + name, '/usr/local/bin/' + name, '/usr/bin/' + name];
  return candidates.filter(Boolean).find((c) => { try { return exists(c); } catch (e) { return false; } }) || name;
}

function binPath(name) {
  return resolveBin(name, {
    packaged: isPackaged(process), resourcesPath: process.resourcesPath, exists: fs.existsSync,
    devRoot: path.join(__dirname, '..', '..')
  });
}

module.exports = { binPath, resolveBin, isPackaged };
