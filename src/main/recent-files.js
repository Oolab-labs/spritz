'use strict';
const fs = require('fs');
// Continue Watching asks for recent history. A local file that is gone (deleted, moved, its drive unplugged)
// would open as nothing, so mark it; the renderer hides it. History itself is untouched, so the card returns
// when the file does. A check that fails for another reason counts as present: never hide a card by mistake.
// The checks are asynchronous and bounded: this runs on the main process at launch and after every Stop, and a
// synchronous existsSync on a stale SMB/NFS mount or a sleeping disk blocked it for seconds per card, freezing
// the UI, libmpv events and cast control. A check that has not answered in time counts as present.
const CHECK_TIMEOUT_MS = 1500;
const fileExists = (p) => fs.promises.access(p).then(() => true, () => false);
function markMissing(entries, exists = fileExists, timeoutMs = CHECK_TIMEOUT_MS) {
  return Promise.all((entries || []).map(async (e) => {
    if (!e || typeof e.src !== 'string' || !e.src.startsWith('/')) return e;
    let timer;
    const late = new Promise((resolve) => { timer = setTimeout(resolve, timeoutMs, true); });
    let present = true;
    try { present = await Promise.race([Promise.resolve().then(() => exists(e.src)), late]); } catch (err) { present = true; } finally { clearTimeout(timer); }
    return present ? e : Object.assign({}, e, { missing: true });
  }));
}
module.exports = { markMissing };
