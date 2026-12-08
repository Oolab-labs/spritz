'use strict';
// DLNA has no "ended" event: a TV that finishes a film and a TV whose Stop was pressed both just report
// STOPPED. The last position it reported tells them apart. It reports once a second and can stop a little
// short of the duration it gave, so the last 10 s count as the end (a Stop that late loses only credits).
const END_WINDOW_SEC = 10;
function finishedOnTv(cur, dur) {
  return Number.isFinite(cur) && Number.isFinite(dur) && dur > 0 && cur > 0 && cur >= dur - END_WINDOW_SEC;
}
module.exports = { finishedOnTv, END_WINDOW_SEC };
