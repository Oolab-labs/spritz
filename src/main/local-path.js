'use strict';
// "Is this a file on this computer?", for the main process: the rules of src/renderer/local-path.js applied
// to the machine Spritz is running on, plus the two things only the main process needs.
//
// Before Windows every caller asked `s.startsWith('/')`. No Windows path starts with a slash, so there a
// local film was taken for something else everywhere: not served to a TV, no poster, no credits, no
// "Continue watching". Every such test now comes here. `platform` is a parameter so that each platform's
// rule can be tested on the other.
const path = require('path');
const shared = require('../renderer/local-path');

const isLocalPath = (s, platform = process.platform) => shared.isLocalPath(s, platform);
const baseName = (s, platform = process.platform) => shared.baseName(s, platform);

// The path a source names, when the source is a file spelled as a path or as a file: URL. Callers test the
// result with isLocalPath().
const { sourceFilePath } = require('./source-path');

// The disk or share a file is on: what stops answering together when it sleeps or is unplugged.
//   macOS    "/Volumes/Name" for an external or network volume, else "/".
//   Windows  "C:\" for a drive, "\\server\share\" for a share.
function diskOf(file, platform = process.platform) {
  const s = String(file == null ? '' : file);
  if (platform === 'win32') return path.win32.parse(s).root || '\\';
  return (/^\/Volumes\/[^/]+/.exec(s) || ['/'])[0];
}

module.exports = { isLocalPath, baseName, sourceFilePath, diskOf };
