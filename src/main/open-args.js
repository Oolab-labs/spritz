'use strict';

// What a launch was asked to open, read from its command line.
//
// On macOS a file or a link handed to Spritz arrives as an open-file or open-url event, and the command line
// matters only to someone who starts Spritz from a terminal. On Windows the command line is the only door:
// Explorer ("Open with", a double-click) and the browser (a magnet: or spritz: link) start Spritz with the
// path or the link as an argument. It is an argument of this process when Spritz was not running, and of a
// second process when it was; that one hands its command line to the first ('second-instance') and exits.
//
// The first argument that looks like something Spritz opens is taken. The Mac's reading is what it always
// was. Windows adds two things:
//   - A switch is never a film. Chromium puts its own switches on the command line it passes on
//     (--allow-file-access-from-files, --original-process-start-time=…), and one whose value ends like a
//     film's name (--log-net-log=C:\logs\net.ts) was opened as one.
//   - A path that is not whole ("film.mkv", "..\films\a.mkv", "\films\a.mkv") is made whole against the folder
//     the launch was made in. Left as it was, mpv read it against the running app's own folder, which is a
//     different one whenever the launch was a second one, and the page did not take it for a file on this
//     computer at all (no next episode from its folder, no thumbnails, nothing to cast).
const path = require('path');

const LINK = /^(magnet:|spritz:|https?:)/i;
const FILM = /\.(mp4|mkv|webm|mov|avi|m4v|flv|ts|wmv|mpg|mpeg|m3u8|m3u|pls|torrent)$/i;
const isOpenable = (a) => a && (LINK.test(a) || FILM.test(a));
// Any address at all ("file:", "smb:"), not a path: a drive letter is one character, a scheme at least two.
const ADDRESS = /^[a-z][a-z0-9+.-]+:/i;

// argv: the arguments after the program's own name. cwd: the folder the launch was made in, or a function
// that gives it; asked for only when a path has to be made whole.
// `platform` is a parameter so that each platform's reading can be tested on the other.
function fromArgv(argv, { platform = process.platform, cwd } = {}) {
  if (platform !== 'win32') return (argv || []).find(isOpenable);
  const a = (argv || []).find((x) => typeof x === 'string' && x[0] !== '-' && isOpenable(x));
  if (!a || ADDRESS.test(a)) return a;
  let dir = null;
  try { dir = typeof cwd === 'function' ? cwd() : cwd; } catch (e) {}
  return typeof dir === 'string' && dir ? path.win32.resolve(dir, a) : a;
}

module.exports = { fromArgv };
