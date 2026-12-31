'use strict';
// WebVTT text moved onto a stream that starts partway through the film.
//
// A stream cut from the middle counts from zero at its origin. Subtitles inside the film are cut to the origin by ffmpeg
// as they are read. A subtitle FILE cannot be: ffmpeg seeking before it makes the line before the origin the new zero
// (every line late by however long that line had been showing), and seeking after it drops lines and moves none. So the
// file is converted whole and its times are moved here.
//
//   - a line that ended before the origin is left out
//   - a line showing AT the origin starts at 0 and keeps what is left of its time
//   - everything else is `origin` seconds earlier
// Times are read as ffmpeg writes them, with or without hours, and written with hours.

const TIMING = /^(\d+(?::\d{2}){1,2}\.\d{3})[ \t]+-->[ \t]+(\d+(?::\d{2}){1,2}\.\d{3})(.*)$/;
const toMs = (s) => { const [whole, ms] = s.split('.'); return whole.split(':').reduce((a, n) => a * 60 + Number(n), 0) * 1000 + Number(ms); };
const p = (n, w) => String(n).padStart(w, '0');
const fromMs = (ms) => p(Math.floor(ms / 3600000), 2) + ':' + p(Math.floor(ms / 60000) % 60, 2) + ':' + p(Math.floor(ms / 1000) % 60, 2) + '.' + p(ms % 1000, 3);

// The lines of WebVTT text moved by `deltaSec` (later when positive). A line that would end at or before zero is left out,
// and one that would start before zero starts at zero and keeps what is left of its time.
function moveVtt(text, deltaSec) {
  const shift = Math.round(Number(deltaSec) * 1000);
  if (!Number.isFinite(shift) || shift === 0) return String(text);
  const kept = [];
  // Blocks are separated by blank lines; a block with a timing line is a cue, anything else (the header, notes, styles) stays.
  for (const block of String(text).replace(/\r\n?/g, '\n').replace(/\n+$/, '').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => TIMING.test(l));
    if (at < 0) { if (block.trim() !== '') kept.push(block); continue; }
    const m = TIMING.exec(lines[at]);
    const end = toMs(m[2]) + shift;
    if (end <= 0) continue;
    lines[at] = fromMs(Math.max(0, toMs(m[1]) + shift)) + ' --> ' + fromMs(end) + m[3];
    kept.push(lines.join('\n'));
  }
  return kept.join('\n\n') + '\n';
}

// Onto a stream whose zero is `originSec` of the film: every line that much earlier.
function rebaseVtt(text, originSec) {
  return Number(originSec) > 0 ? moveVtt(text, -Number(originSec)) : String(text);
}

module.exports = { rebaseVtt, moveVtt };
