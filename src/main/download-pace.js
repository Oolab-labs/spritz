'use strict';
// Is the download keeping up with the film? (bufferHealth in buffer-plan.js gives the answer; this decides what it is
// asked.) Two things made the answer wrong (2026-12-23):
//  - it was asked of webtorrent's speed of the last few seconds, so one burst or one gap flipped "will stall" on and
//    off. The pace is the average over the last half minute of this file's own bytes; in a file's first seconds,
//    with too little to average, the speed of the moment as before.
//  - a film just opened was measured against the length of the film before: the player goes on reporting that one
//    until it has the new file open. A length counts only once it is this file's (timedFile).
const { bufferHealth } = require('./buffer-plan');

const WINDOW_MS = 30000, ENOUGH_MS = 5000;

function createPace() {
  let of = null, seen = []; // the file, and [time, bytes of it here] once a second
  function steady(file, downloaded, now) {
    if (file !== of || (seen.length && downloaded < seen[seen.length - 1][1])) { of = file; seen = []; }
    if (Number.isFinite(downloaded) && Number.isFinite(now)) seen.push([now, downloaded]);
    while (seen.length > 2 && now - seen[1][0] >= WINDOW_MS) seen.shift();
    if (seen.length < 2) return null;
    const ms = seen[seen.length - 1][0] - seen[0][0];
    return ms >= ENOUGH_MS ? (seen[seen.length - 1][1] - seen[0][1]) * 1000 / ms : null;
  }
  return {
    // file: the one being played; downloaded: how much of it is here; instantBps: webtorrent's own speed.
    health({ file, downloaded, instantBps, bufferedBytesAhead, durationSec, timedFile, now }) {
      const avg = file ? steady(file, downloaded, now) : null;
      return bufferHealth({ bufferedBytesAhead, downloadBps: avg === null ? instantBps : avg, fileBytes: file && file.length,
        durationSec: file && timedFile === file ? durationSec : 0 });
    }
  };
}

module.exports = { createPace, WINDOW_MS };
