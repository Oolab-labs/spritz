'use strict';
const path = require('path');

// The name the Spritz Receiver shows for a film: the file's name without its extension, as the Mac shows it.
// Only a short alphanumeric suffix counts as an extension, so "Show.S01E02" keeps its episode number.
function receiverTitle(src) {
  try {
    const s = String(src || '').replace(/^file:\/\//, '').split(/[?#]/)[0];
    const name = path.basename(decodeURIComponent(s));
    return name ? name.replace(/\.[a-z0-9]{2,4}$/i, '') : null;
  } catch (e) { return null; }
}

module.exports = { receiverTitle };
