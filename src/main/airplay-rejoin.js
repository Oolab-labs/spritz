'use strict';
// When the next episode follows one that ended on AirPlay, the route must be handed the new item only once
// that item has loaded here. Found on the LG 2026-12-08: rejoining straight after prepare() sent macOS an item
// that had not loaded yet, and the TV refused it (AVFoundation -11800 / -12792 on OriginalNetworkContentURL);
// the first episode's handoff always came after the item was ready (status 1). So a request waits for ready.
function rejoinGate() {
  let wanted = null, ready = null;
  const take = () => { if (wanted && wanted === ready) { wanted = null; return true; } return false; };
  return {
    prepared() { ready = null; },                 // a new item: not ready yet
    ready(url) { ready = url || null; return take(); },
    request(url) { wanted = url || null; return take(); },
    cancel() { wanted = null; },                  // the item failed, or a cast/stop took over
    pending: () => wanted,
  };
}
module.exports = { rejoinGate };
