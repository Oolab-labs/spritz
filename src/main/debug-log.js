'use strict';

// Where the opt-in debug logs are written (SPRITZ_DEBUG=1): spritz-cast.log and spritz-torrent.log.
//   macOS    /tmp, where they have always been and where the notes that ask for them say to look.
//   Windows  has no /tmp. "/tmp/x" there means \tmp\x on the current drive, a folder that does not exist, so
//            every write failed inside its try/catch and SPRITZ_DEBUG logged nothing, on the platform that is
//            being debugged. There they go to the person's own temp folder (%TEMP%).
// lanserver.js, dlna.js and torrent.js write to files of the same names: the cast log is one timeline only if
// they name the same file.
const os = require('os');
const path = require('path');

// `platform` and `tmpdir` are parameters so that the Windows path can be tested on a Mac and the Mac's on Windows.
function debugLogPath(name, { platform = process.platform, tmpdir = os.tmpdir } = {}) {
  return platform === 'win32' ? path.win32.join(tmpdir(), name) : '/tmp/' + name;
}

module.exports = { debugLogPath };
