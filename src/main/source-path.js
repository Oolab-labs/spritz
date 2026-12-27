'use strict';
// The window names a local film by its plain path ("/Films/100% Wolf.mkv"). Only a file:// URL is percent-encoded.
// Decoding both threw on a lone "%", which ended every cast before it began, and turned "Movie%20Night.mkv" into a
// file that is not there.
//
// Windows: a file: URL has its drive in the URL's path ("file:///C:/Films/a.mkv") or a server as its host, so only
// fileURLToPath reads it. `platform` is a parameter so that each platform's rule can be tested on the other.
const { fileURLToPath } = require('url');
const { isLocalPath, baseName } = require('../renderer/local-path');

function sourceFilePath(source, platform = process.platform) {
  const s = String(source == null ? '' : source);
  if (platform === 'win32') {
    if (!/^file:/i.test(s)) return s;
    try { return fileURLToPath(s, { windows: true }); } catch (e) { return ''; }
  }
  if (!/^file:\/\//i.test(s)) return s;
  const p = s.slice(7);
  try { return decodeURIComponent(p); } catch (e) { return p; }
}

// The name to show for a source: a local file's own name, or the last part of a URL's path.
function sourceName(source, platform = process.platform) {
  const s = String(source == null ? '' : source);
  const file = sourceFilePath(s, platform);
  if (isLocalPath(file, platform)) return baseName(file, platform);
  const last = s.split('/').pop().split('?')[0] || '';
  try { return decodeURIComponent(last); } catch (e) { return last; }
}

module.exports = { sourceFilePath, sourceName };
