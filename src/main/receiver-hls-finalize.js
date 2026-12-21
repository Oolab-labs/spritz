'use strict';

// Declare an open EVENT playlist complete once its producer has exited cleanly and the segments add up to
// the film. The strictness is the point: an ENDLIST on a stream that is still growing ends the film early,
// so an error/killed producer, unknown duration or an incomplete presentation must remain an open EVENT.
// Two users: the source-selected receiver path rewrites the file on disk and keeps the EVENT type; the
// AirPlay serve path (lanserver serveHlsFile) passes { vod: true } to also relabel it VOD at serve time,
// because an LG AirPlay receiver treats an EVENT playlist as live even with ENDLIST.
function completedPlaylist(text, duration, code, signal, opts) {
  if (typeof text !== 'string' || code !== 0 || signal || !Number.isFinite(duration) || duration <= 0 ||
      !text.startsWith('#EXTM3U') || /^#EXT-X-ENDLIST/m.test(text) ||
      !/^#EXT-X-PLAYLIST-TYPE:EVENT/m.test(text)) return null;
  let seconds = 0, segments = 0, longest = 0;
  const lines = text.trim().split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('#EXTINF:')) continue;
    const match = /^#EXTINF:(\d+(?:\.\d+)?),/.exec(lines[i]);
    if (!match || !lines[i + 1] || lines[i + 1].startsWith('#')) return null;
    const length = Number(match[1]);
    if (!(length > 0)) return null;
    seconds += length; segments++; if (length > longest) longest = length;
  }
  // Allow the container's duration to run past the last video frame (audio padding: 0.284 s on a resume measured
  // on the LG, 2026-12-21), up to half the longest segment, which a whole missing segment always exceeds. Never
  // less than the 0.25 s this used to allow. Segment history itself remains unchanged.
  const shortBy = Math.max(0.25, longest / 2);
  if (!segments || seconds < duration - shortBy || seconds > duration + 2) return null;
  const done = text.trimEnd() + '\n#EXT-X-ENDLIST\n';
  return opts && opts.vod ? done.replace(/^#EXT-X-PLAYLIST-TYPE:EVENT/m, '#EXT-X-PLAYLIST-TYPE:VOD') : done;
}
// What the LAN server sends for one playlist request. `finish` is the producer's exit for this session's media
// playlist (null otherwise); `start` the spritzStart a TV app load asks with (NaN when none). A finished playlist
// goes out VOD + ENDLIST whether or not a start is asked: with the start, the TV app used to get the open EVENT
// playlist, and the LG started that at the live edge and ignored seeks for ~5 s (rc.19 hardware pass). Null: the
// file as written.
function servedPlaylist(text, finish, start) {
  let body = null;
  if (finish) body = completedPlaylist(text, finish.duration, finish.code, finish.signal, { vod: true });
  if (Number.isFinite(start) && start >= 0) body = require('./hls-start-position').playlist(body || text, start);
  return body;
}
module.exports = { completedPlaylist, servedPlaylist };
