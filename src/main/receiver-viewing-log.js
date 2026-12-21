'use strict';
// What the viewer lived through on the TV, as log lines: buffering during the film and how long it lasted, and
// whether a pause was asked for here. The TV already reports all of it; nothing here is sent or acted on.
//
// `stalled` is left out on purpose: on the LG it fires at every segment boundary while the film plays on.
const ASKED_MS = 5000; // a pause this long after our own request is someone else's

function create({ log, clock }) {
  const asks = new Map(); // receiverId → { what, at }
  const secs = (ms) => (ms / 1000).toFixed(1) + 's';

  /** This Mac sent play or pause to that TV. */
  function asked(receiverId, what) { if (what === 'play' || what === 'pause') asks.set(receiverId, { what, at: clock() }); }

  /** A position report: only whether the TV is seeking, so the wait that follows can say so. */
  function position(s, msg) { if (typeof msg.seeking === 'boolean') s.seekingNow = msg.seeking; }

  /** A state report, before the session takes it. Returns what to add to a paused / playing line. */
  function state(s, msg) {
    const waiting = Array.isArray(msg.flags) && msg.flags.includes('waiting');
    const id = String(s.receiverId).slice(0, 8);
    if (s.bufferingSince == null) {
      if (waiting && msg.state === 'playing' && s.state === 'playing') {
        s.bufferingSince = clock();
        log(id + ' buffering' + (Number.isFinite(s.currentTime) ? ' at ' + s.currentTime.toFixed(1) + 's' : '') + (s.seekingNow ? ' after a seek' : ''));
      }
    } else if (!waiting || msg.state !== 'playing') {
      log(id + ' buffering ended after ' + secs(clock() - s.bufferingSince) + (msg.state === 'playing' ? '' : ' (' + msg.state + ')'));
      s.bufferingSince = null;
    }
    const paused = msg.state === 'paused' && s.state === 'playing', resumed = msg.state === 'playing' && s.state === 'paused';
    if (!paused && !resumed) return '';
    const a = asks.get(s.receiverId);
    asks.delete(s.receiverId);
    return a && a.what === (paused ? 'pause' : 'play') && clock() - a.at <= ASKED_MS ? ' (asked by this Mac)' : ' (not asked by this Mac)';
  }

  return { asked, position, state };
}

module.exports = { create };
