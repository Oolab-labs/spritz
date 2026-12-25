'use strict';
// Where the opt-in diagnostic logs go (SPRITZ_DEBUG=1): spritz-cast.log, spritz-dlna.log, spritz-torrent.log.
//   macOS    /tmp, as always: the place people were told to look, and what the notes and tests name.
//   Windows  the user's temp folder. "/tmp/…" there means \tmp on the current drive, which does not
//            exist, so every line was thrown away, and these logs are what a Windows cast is
//            diagnosed with.
// `platform` and `tmpdir` are parameters so that both rules can be tested on either system.
const os = require('os');
const path = require('path');

function debugLogPath(name, platform = process.platform, tmpdir = os.tmpdir) {
  const file = 'spritz-' + name + '.log';
  return platform === 'win32' ? path.win32.join(tmpdir(), file) : '/tmp/' + file;
}

module.exports = { debugLogPath };
