'use strict';

// Which films can be cast with nothing prepared for them when they are opened.
//
// At every load main.js prepares a stream for AirPlay (resolveCastable in the player:load handler). The picker
// is macOS's own and takes the film the instant it is tapped, so the stream has to be there first: for an
// MKV, AVI or TS that is an ffmpeg remux of the whole film, or a 1080p transcode of it, running beside local
// playback. The page's one Cast button waits on it too: it is shown once main reports the film "castable",
// and that report came out of this preparation.
//
// Where there is no AirPlay (Windows; a Mac whose AirPlay add-on did not load) the preparation is for a route
// that does not exist, and there it cannot even be paused while another route casts. The other routes never
// used it: Google Cast, DLNA and a Spritz TV each make their own stream when they are picked
// (resolveChromecast, resolveDlna, playToReceiver). What they need is a source they can read themselves: a
// file on this computer, or a torrent's stream. For those main says "castable" at once and prepares nothing.
//
// Anything else still goes the old way. For a web address that costs nothing (no ffmpeg is started), and
// Google Cast is given the address it yields (castUrl, in cast:load).
const { isTorrentSource } = require('./receiver-playhead');
const { isLocalPath, sourceFilePath } = require('./local-path');

// `platform` is a parameter so that each platform's idea of a local path can be tested on the other.
function castableUnprepared(source, platform = process.platform) {
  const s = String(source == null ? '' : source);
  if (isTorrentSource(s)) return true;
  // The same reading of a source as the three routes' own resolvers. A name that cannot be read (the Mac's
  // percent-decoding refuses a lone "%") is not one of these: it goes the old way, which refuses it as before.
  try { return isLocalPath(sourceFilePath(s, platform), platform); } catch (e) { return false; }
}

module.exports = { castableUnprepared };
