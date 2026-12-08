'use strict';
// mpv per-file options for a loadfile.
// First load: aid=1 + sid=no (default audio, subs off), and it plays.
// A return from a TV (restore): re-apply the captured aid/sid so the language and subtitle choice survive
// the reload, and load PAUSED at the TV's position. Decided 2026-12-06 (C23): a cast often ends with
// nobody at the Mac (the TV turned off, its Cast app closed, Wi-Fi dropped), and playing on into an empty
// room loses the place. The renderer says why it is paused.
function loadOpts({ start, restore, savedAid, savedSid } = {}) {
  const aid = restore && savedAid ? savedAid : '1';
  const sid = restore && savedSid ? savedSid : 'no';
  const opts = ['vid=1', 'aid=' + aid, 'sid=' + sid, 'pause=' + (restore ? 'yes' : 'no')];
  if (typeof start === 'number' && start > 0) opts.push('start=+' + start);
  return opts.join(',');
}
module.exports = { loadOpts };
