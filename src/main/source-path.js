'use strict';
// The window names a local film by its plain path ("/Films/100% Wolf.mkv"). Only a file:// URL is percent-encoded.
// Decoding both threw on a lone "%", which ended every cast before it began, and turned "Movie%20Night.mkv" into a
// file that is not there.
const path = require('path');

function sourceFilePath(source) {
  const s = String(source == null ? '' : source);
  if (!/^file:\/\//i.test(s)) return s;
  const p = s.slice(7);
  try { return decodeURIComponent(p); } catch (e) { return p; }
}

// The name to show for a source: a local file's own name, or the last part of a URL's path.
function sourceName(source) {
  const s = String(source == null ? '' : source);
  if (s.startsWith('/') || /^file:\/\//i.test(s)) return path.basename(sourceFilePath(s));
  const last = s.split('/').pop().split('?')[0] || '';
  try { return decodeURIComponent(last); } catch (e) { return last; }
}

module.exports = { sourceFilePath, sourceName };
