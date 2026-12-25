'use strict';
// The ffmpeg and ffprobe a test runs for real, or undefined when this computer has none: the test then skips.
//
//   tool('ffmpeg')      any working build, to make a fixture with or to run a route through
//                         the Mac, Linux   Homebrew's or the system's: the three places these tests have always looked
//                         Windows          the checkout's own bin\ffmpeg.exe, where build/fetch-win-deps.js puts the pinned
//                                          build and where the app itself looks in development (src/main/bin-path.js)
//   bundled('ffmpeg')   the build that ships, for the tests that are about what THAT one can do
//                         the Mac          the installed app's, else the checkout's bin/ffmpeg
//                         Windows          the checkout's bin\ffmpeg.exe: the pinned build is the one that ships
//
// Each test used to carry its own copy of the Mac's list. On Windows none of those places exists, so every test that
// runs ffmpeg skipped there whether or not ffmpeg was to hand, and nothing that makes a stream for a TV was run.
// Windows looks in the checkout only, never on PATH: which tests run must not depend on what else a machine has.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');

// `platform`, `root` and `exists` are parameters so that each computer's places can be checked on the other.
function places(name, { platform = process.platform, root = ROOT } = {}) {
  if (platform === 'win32') return [path.win32.join(root, 'bin', name + '.exe')];
  return ['/opt/homebrew/bin/' + name, '/usr/local/bin/' + name, '/usr/bin/' + name];
}
function shippedPlaces(name, { platform = process.platform, root = ROOT } = {}) {
  if (platform === 'win32') return [path.win32.join(root, 'bin', name + '.exe')];
  return ['/Applications/Spritz.app/Contents/Resources/bin/' + name, path.posix.join(root, 'bin', name)];
}
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } };

const tool = (name, opts = {}) => places(name, opts).find(opts.exists || ((p) => fs.existsSync(p)));
const bundled = (name, opts = {}) => shippedPlaces(name, opts).find(opts.exists || isFile);

module.exports = { tool, bundled };
