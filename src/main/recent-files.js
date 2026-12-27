'use strict';
const fs = require('fs');
const { isLocalPath } = require('./local-path');
// Continue Watching asks for recent history. A local file that is gone (deleted, moved, its drive unplugged)
// would open as nothing, so mark it; the renderer hides it. History itself is untouched, so the card returns
// when the file does. A check that fails for another reason counts as present: never hide a card by mistake.
// The checks are asynchronous and bounded: this runs on the main process at launch and after every Stop, and a
// synchronous existsSync on a stale SMB/NFS mount or a sleeping disk blocked it for seconds per card, freezing
// the UI, libmpv events and cast control. A check that has not answered in time counts as present, and is marked
// slow: the poster request (thumb:at) stats the file synchronously on main, so a card whose check hung must not ask
// for one, or the same stalled mount freezes main again, once per card.
const CHECK_TIMEOUT_MS = 1500;
const fileExists = (p) => fs.promises.access(p).then(() => true, () => false);
function markMissing(entries, exists = fileExists, timeoutMs = CHECK_TIMEOUT_MS) {
  return Promise.all((entries || []).map(async (e) => {
    if (!e || !isLocalPath(e.src)) return e;
    let timer;
    const late = new Promise((resolve) => { timer = setTimeout(resolve, timeoutMs, true); });
    let present = true, slow = false;
    const check = Promise.resolve().then(() => exists(e.src)).then((v) => ({ v }));
    try {
      const r = await Promise.race([check, late]);
      if (r === true) slow = true; else present = r.v;
    } catch (err) { present = true; } finally { clearTimeout(timer); }
    if (slow) return Object.assign({}, e, { slow: true });
    return present ? e : Object.assign({}, e, { missing: true });
  }));
}
// Resolves once the disk has answered for this file, however long that takes: whether it is there.
module.exports = { markMissing, answers: (p) => fileExists(p) };
