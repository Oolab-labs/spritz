(function (root) {
  'use strict';
  // What a file on this computer looks like, as opposed to a web address, a magnet link or a torrent's key.
  //   macOS     it starts with "/".
  //   Windows   a drive ("C:\Films\a.mkv", "C:/Films/a.mkv") or a network share ("\\nas\films\a.mkv");
  //             a leading "/" counts there too (Windows reads it as the root of the current drive).
  // `platform` is process.platform. The page has no process: the preload hands it over as soda.platform.
  // Without one the Mac's rule applies, which is what every caller had before Windows.
  function isLocalPath(s, platform) {
    if (typeof s !== 'string' || !s) return false;
    if (s.charAt(0) === '/') return true;
    return platform === 'win32' && (/^[A-Za-z]:[\\/]/.test(s) || /^\\\\[^\\/]+[\\/]+[^\\/]/.test(s));
  }
  // Where the last part of a path or address begins. On Windows "\" separates too; on the Mac it is an
  // ordinary character that a file's name may contain.
  function lastSeparator(s, platform) {
    var str = String(s), slash = str.lastIndexOf('/');
    return platform === 'win32' ? Math.max(slash, str.lastIndexOf('\\')) : slash;
  }
  // "/Films/Show/E01.mkv" → "E01.mkv"; "C:\Films\E01.mkv" → "E01.mkv" on Windows.
  function baseName(s, platform) {
    var str = String(s);
    return str.slice(lastSeparator(str, platform) + 1);
  }
  // The folder part, without its trailing separator: "" when there is none.
  function dirName(s, platform) {
    var str = String(s), i = lastSeparator(str, platform);
    return i < 0 ? '' : str.slice(0, i);
  }
  var api = { isLocalPath: isLocalPath, lastSeparator: lastSeparator, baseName: baseName, dirName: dirName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzLocalPath = api;
})(typeof window !== 'undefined' ? window : this);
