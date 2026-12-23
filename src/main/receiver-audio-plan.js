'use strict';

// Source audio ordinals are FFmpeg's 0:a:N, never HTML audioTracks indices.
//
// `hint` is the track the Mac is playing at the first cast. It is advisory: an explicit `requested`
// wins and stays strict, but a hint the source does not have (external audio file, stale id) falls
// back to track 0 rather than failing the cast.
//
// `lang` is the show's saved audio language (2026-12-23). The Mac's player opens every file on its first
// track, so the hint alone sent each next episode back to that one. A hinted track in another language
// gives way to the first track in the saved one; a hinted track in that language stays (two English
// tracks: the one the Mac plays). A language the source does not have changes nothing.
//
// Languages are compared as languages, not as text: mpv and the probe can name one differently (measured on an MKV
// with an IETF language element: mpv 'fr', ffprobe 'fre'), and the saved one may come from either.
function langOf(track) { const l = track && typeof track.lang === 'string' ? track.lang.trim().toLowerCase() : ''; return l && l !== 'und' ? l : null; }
// 'fre', 'fra', 'fr' and 'fr-CA' are all 'fr'. A code Intl does not know stands for itself.
function langKey(code) {
  const c = typeof code === 'string' ? code.trim().toLowerCase() : '';
  if (!c || c === 'und') return null;
  try { return new Intl.Locale(c).language || c; } catch (e) { return c; }
}
function selectSourceAudio(info, requested, hint, lang) {
  const audio = info && Array.isArray(info.audio) ? info.audio : [];
  const hinted = requested == null && Number.isInteger(hint) ? audio.find(track => track.idx === hint) : null;
  const want = requested == null ? langKey(lang) : null;
  const spoken = want && !(hinted && langKey(hinted.lang) === want) ? audio.find(track => langKey(track.lang) === want) : null;
  const index = requested != null ? requested : spoken ? spoken.idx : hinted ? hint : 0;
  if (!Number.isInteger(index) || index < 0 || index > 31) throw new Error('Invalid source audio index');
  if (!audio.length) {
    if (requested != null) throw new Error('Source audio inventory unavailable');
    return { index: 0, catalog: [], info };
  }
  const selected = audio.find(track => track.idx === index);
  if (!selected) throw new Error('Source audio track unavailable');
  return {
    index,
    catalog: audio.slice(0, 32).map(track => ({
      id: 'source-audio-' + track.idx,
      title: String(track.name || 'Audio ' + (track.idx + 1)).slice(0, 128),
      lang: String(track.lang || 'und').slice(0, 64),
      selected: track.idx === index,
      // For the TV's list ("5.1 · E-AC-3", mockup next-ui tracks-next). Only values the protocol accepts.
      ...(Number.isInteger(track.channels) && track.channels >= 1 && track.channels <= 16 ? { channels: track.channels } : {}),
      ...(typeof track.codec === 'string' && /^[a-z0-9_]{1,16}$/.test(track.codec) ? { codec: track.codec } : {})
    })),
    // Plan audio compatibility against the chosen track, including its codec/channels.
    info: { ...info, audio: [selected] }
  };
}

// mpv's `aid` is 1-based per stream type; FFmpeg's 0:a:N is 0-based. 'auto'/'no'/unset mean the
// viewer made no explicit choice.
function audioOrdinalFromAid(aid) {
  const n = typeof aid === 'number' ? aid : /^\d+$/.test(String(aid)) ? Number(aid) : NaN;
  return Number.isInteger(n) && n >= 1 ? n - 1 : null;
}

module.exports = { selectSourceAudio, audioOrdinalFromAid, langOf, langKey };
