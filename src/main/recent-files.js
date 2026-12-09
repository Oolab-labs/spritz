'use strict';
const fs = require('fs');
// Continue Watching asks for recent history. A local file that is gone (deleted, moved, its drive unplugged)
// would open as nothing, so mark it; the renderer hides it. History itself is untouched, so the card returns
// when the file does. A check that fails for another reason counts as present: never hide a card by mistake.
function markMissing(entries, exists = fs.existsSync) {
  return (entries || []).map((e) => {
    if (!e || typeof e.src !== 'string' || !e.src.startsWith('/')) return e;
    let present = true;
    try { present = exists(e.src); } catch (err) { present = true; }
    return present ? e : Object.assign({}, e, { missing: true });
  });
}
module.exports = { markMissing };
