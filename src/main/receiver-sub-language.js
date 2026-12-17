'use strict';
// The show's subtitle language and a Spritz Receiver (2026-12-17). The Mac remembers a subtitle language per show
// (a local folder or a torrent season pack, history prefs `subLang`). A film sent to the TV starts with the first
// track in that language, or with subtitles off when Off was saved; with nothing saved, or no such track, the
// choice stays the TV's as before. Languages compare in lower case, as the Mac's own player does.

function norm(lang) { return typeof lang === 'string' && lang ? lang.toLowerCase() : null; }

// The track id a film should start with, 'off', or undefined to leave it to the TV.
function pick(subtitles, lang) {
  const want = norm(lang);
  if (!want) return undefined;
  if (want === 'off') return 'off';
  const hit = (Array.isArray(subtitles) ? subtitles : []).find((s) => s && norm(s.lang) === want);
  return hit ? hit.id : undefined;
}

// A track's language for saving: 'off' for Off, null when the track has none (nothing reusable to save).
function langOf(subtitles, trackId) {
  if (trackId === 'off') return 'off';
  const hit = (Array.isArray(subtitles) ? subtitles : []).find((s) => s && s.id === trackId);
  return hit ? norm(hit.lang) : null;
}

module.exports = { pick, langOf };
