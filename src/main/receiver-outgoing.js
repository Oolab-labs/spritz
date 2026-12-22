'use strict';

// The stream of the episode a TV is leaving, kept open until the next one plays there.
//
// Opening the next episode on the Mac used to close the TV's stream at once, seconds before the new one was ready: the
// TV's player failed and "Can't play" filled the screen on every episode change (logs 2026-12-21/22, scope X5). Each cast
// has its own server, so the old one can go on answering meanwhile.
//
// It is held here, apart from main's receiverPlan, so no seek, position or track change can reach the film being left.
// One at a time. Every way the change can end must call release(); the limit is only for one that was missed.
const LIMIT_MS = 5 * 60 * 1000;

function createOutgoing({ log = () => {}, setTimer = setTimeout, clearTimer = clearTimeout, limitMs = LIMIT_MS } = {}) {
  let held = null, timer = null;
  function release(why) {
    if (!held) return false;
    const { plan } = held;
    held = null;
    clearTimer(timer); timer = null;
    try { plan.transport.teardown(); } catch (e) { log('old stream did not close cleanly: ' + e.message); }
    log('old stream closed (' + why + ')');
    return true;
  }
  return {
    release,
    keep(plan) {
      release('a newer one is kept');
      held = { plan };
      timer = setTimer(() => release('time limit'), limitMs);
      if (timer && timer.unref) timer.unref();
      log('old stream kept until the next episode plays');
    },
    // Is a stream being kept for this TV?
    keptFor: (receiverId) => !!held && held.plan.receiverId === receiverId,
    // The TV names the film it holds. Any other than the kept one means it has moved on.
    heard(receiverId, mediaId) {
      if (held && held.plan.receiverId === receiverId && mediaId && mediaId !== held.plan.mediaId) release('the next episode is on the TV');
    },
    // The TV's player gave up on a film: nothing reads the kept stream any more, or the new one failed there.
    failed(receiverId) { if (held && held.plan.receiverId === receiverId) release('the TV stopped with an error'); }
  };
}

module.exports = { createOutgoing, LIMIT_MS };
