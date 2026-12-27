'use strict';
// Paths in tests are written the way a Mac writes them ('/tmp/vod/3.ts'): short, and the same in every test.
// Code that builds a path with Node's `path` answers in the spelling of the computer it runs on, so on Windows
// the same file comes back as '\tmp\vod\3.ts'. A test that compares such an answer with a literal respells the
// literal first, and still compares exactly: nothing is loosened to a pattern.
//   native('/tmp/vod/3.ts')        '/tmp/vod/3.ts' on a Mac, '\tmp\vod\3.ts' on Windows
// Only the separators change, as they do in path.join's own answer. What a test feeds IN can stay as written
// (Windows takes '/' too); native() is for what the code is expected to hand back.
const path = require('path');

// `sep` is a parameter so that the Windows spelling can be checked on a Mac and the Mac's on Windows.
const native = (posix, sep = path.sep) => String(posix).split('/').join(sep);

// A film on a disk of its own, named the way this computer names one. "Which disk is this on" is read from
// the path (src/main/local-path.js diskOf), by another rule on each platform:
//   the Mac      onDisk('NAS', 'a.mkv') is '/Volumes/NAS/a.mkv'; onDisk(null, 'a.mkv'), the Mac's own disk, '/films/a.mkv'
//   Windows      'N:\a.mkv', a drive under the disk's first letter; its own disk, 'C:\films\a.mkv'
// A Mac path means nothing to the Windows rule (every '/Volumes/…' is on the drive Spritz runs from), so a
// test about one disk hanging while another answers has to name its disks through here.
// On Windows they are drives, not shares ('\\NAS\films'), though a share is as much a disk to the app: should
// anything ever look for one of these files, a drive that is not there says so at once, and a server that is not
// there only after the network has been asked.
function onDisk(disk, name, platform = process.platform) {
  if (platform === 'win32') return disk ? disk.charAt(0).toUpperCase() + ':\\' + name : 'C:\\films\\' + name;
  return disk ? '/Volumes/' + disk + '/' + name : '/films/' + name;
}

module.exports = { native, onDisk };
