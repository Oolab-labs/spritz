'use strict';

// The DLNA content-feature flags, in one place because they have to be byte-identical in two.
//
// A strict webOS renderer compares the `contentFeatures.dlna.org` HTTP header against the
// protocolInfo in the SOAP DIDL and refuses the item when they differ. Those two strings were
// written out separately — in lanserver.js and dlna.js — each carrying a comment telling the next
// person to keep them in step. That works right up until someone changes one of them, which is
// what adding a third case would have been.
//
//   STATIC — a complete, fully seekable source. OP=01 (byte-range seek) plus
//            STREAMING|BACKGROUND|CONNECTION_STALL|DLNA_V15.
//   LIVE   — a still-downloading torrent served through the /dlna/ proxy, read straight through: OP=00, NO
//            byte-seek, plus S0_INCREASE|SN_INCREASE, a source with no fixed end. The television can then
//            never seek onto pieces that have not arrived — and cannot seek at all: no scrubber, and a cast
//            from mid-film starts at 0:00. Now only the fallback (SPRITZ_TORRENT_SEEK=0).
//
// CI=0 in both: not transcoded.
const STATIC = 'DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000';
const LIVE = 'DLNA.ORG_OP=00;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=0D500000000000000000000000000000';

// Letting the television seek inside a still-downloading torrent. ON BY DEFAULT since rc.20.
//
// The claim it makes to the TV — this source is complete and you may byte-seek anywhere in it — holds
// because the proxy prioritises the pieces behind a range before serving it (seek-window.js and torrent.js's
// ensureBytes). Checked on the LG 2026-12-14 against a local seeder capped at 1 and 5 MB/s: resume at 9:00,
// seek back, seek forward and a plain start all passed (7 of 7, start error under 1.4 s); with it off, 6 of
// 7 failed — resumes never started and seeks landed 25 s off. Not yet watched on a real public swarm.
//
//   SPRITZ_TORRENT_SEEK=0   back to the read-straight-through profile (LIVE)
//
const SEEK_ENABLED = () => process.env.SPRITZ_TORRENT_SEEK !== '0';

// Which profile a URL gets. The /dlna/ path is the torrent proxy and nothing else — every other URL
// this app hands a renderer is a complete file served by /file/.
function flagsFor(url) {
  const proxied = /\/dlna\//.test(String(url || ''));
  if (!proxied) return STATIC;
  return SEEK_ENABLED() ? STATIC : LIVE;
}

module.exports = { STATIC, LIVE, flagsFor, SEEK_ENABLED };
