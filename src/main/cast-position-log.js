'use strict';

// Each position Continue Watching saves during a Chromecast cast, checked against what the TV said.
//
// On 2026-12-16 two episodes cast over Chromecast saved the TV's raw stream clock instead of film time
// (E03 at 7:46 of 25:21, E04 at 13:05 of 25:58), in the episodes where the LG kept dropping the Cast
// connection. The live pipe's clock starts at zero at the film time the stream began (the offset), and
// main.js adds that offset only while a stream is live. This module records the last reading and
// turns a save into one debug-log line that says whether it matches film time or the raw clock, and
// flags a status frame that arrived with no live stream, where no offset is added.

const NEAR = 2;   // seconds: "the same reading"
const FAR = 15;   // seconds: further than a few throttled saves can drift

const s = (n) => Math.round(n) + 's';

function createPositionLog() {
  let last = null;        // { raw, origin, film, hasStream }
  let inBareRun = false;  // reporting frames without a live stream once per run

  return {
    // One TV status frame, as main.js handled it. Returns a line to log, or null.
    noteStatus({ raw, origin, film, hasStream }) {
      if (!Number.isFinite(raw)) return null;
      last = { raw, origin: Number.isFinite(origin) ? origin : 0, film: Number.isFinite(film) ? film : raw, hasStream: !!hasStream };
      if (hasStream) { inBareRun = false; return null; }
      if (inBareRun || !(raw > 1)) return null;
      inBareRun = true;
      return 'cast status arrived with no live stream: TV clock ' + s(raw) + ' passed on with no offset';
    },
    // One save of the resume position. Returns { line, suspect }.
    describeSave({ pos, dur, title }) {
      const name = String(title || '').slice(0, 60);
      const head = 'Continue Watching saved ' + s(pos) + ' of ' + s(dur) + ' for "' + name + '"';
      if (!last) return { line: head + ' — no reading from the TV yet', suspect: false };
      const reading = 'film ' + s(last.film) + ' = TV clock ' + s(last.raw) + ' + offset ' + s(last.origin) +
        (last.hasStream ? '' : ', no live stream');
      let why = null;
      if (last.origin > 0 && Math.abs(pos - last.raw) < NEAR && Math.abs(pos - last.film) > FAR) {
        why = 'matches the TV clock without the ' + s(last.origin) + ' offset';
      } else if (Math.abs(pos - last.film) > FAR) {
        why = s(Math.abs(pos - last.film)) + ' from the last film position';
      }
      return why
        ? { line: head + ' — SUSPECT: ' + why + ' (last reading: ' + reading + ')', suspect: true }
        : { line: head + ' (last reading: ' + reading + ')', suspect: false };
    },
  };
}

module.exports = { createPositionLog };
