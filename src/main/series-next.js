'use strict';
// Which file in a folder continues the series that `current` belongs to, or null.
// Conservative on purpose: auto-advance that guesses wrong plays an unrelated video, which is worse
// than stopping. A file only counts as an episode when its name carries an episode marker
// (S01E02, 1x02, "Episode 2"/"Ep 2"/"E02", or a lone 1-3 digit number with the same text around it).
// Within one series (same normalised text before the marker) the next file is the lowest
// (season, episode) above the current one, so gaps and season rollovers work.

const norm = (s) => s.toLowerCase().replace(/[\s._\-()[\]]+/g, ' ').trim();
const stem = (name) => name.replace(/\.[^.]+$/, '');

function parse(name) {
  const s = stem(name);
  let m = s.match(/^(.*?)(?<![a-z\d])s(\d{1,2})[\s._-]*e(\d{1,3})(?!\d)/i);
  if (m) return { key: 'se|' + norm(m[1]), season: +m[2], episode: +m[3] };
  m = s.match(/^(.*?)(?<!\d)(\d{1,2})x(\d{2,3})(?!\d)/i);
  if (m) return { key: 'se|' + norm(m[1]), season: +m[2], episode: +m[3] };
  m = s.match(/^(.*?)(?<![a-z])(?:episode|ep|e)[\s._-]*(\d{1,3})(?!\d)/i);
  if (m) return { key: 'ep|' + norm(m[1]), season: 0, episode: +m[2] };
  m = s.match(/^(.*?)(?<!\d)(\d{1,3})(?!\d)(.*)$/);
  if (m) return { key: 'n|' + norm(m[1]) + '|' + norm(m[3]), season: 0, episode: +m[2] };
  return null;
}

function nextInSeries(files, current) {
  const cur = parse(current);
  if (!cur) return null;
  let best = null, bestEp = null;
  for (const f of files) {
    if (f === current) continue;
    const p = parse(f);
    if (!p || p.key !== cur.key) continue;
    const after = p.season > cur.season || (p.season === cur.season && p.episode > cur.episode);
    if (!after) continue;
    if (!bestEp || p.season < bestEp.season || (p.season === bestEp.season && p.episode < bestEp.episode)) { best = f; bestEp = p; }
  }
  return best;
}

module.exports = { nextInSeries, parse };
