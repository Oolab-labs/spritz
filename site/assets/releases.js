'use strict';

// What the pages know about Spritz's releases, read live from GitHub's public API: there is no build step and nothing to
// update by hand when a release is published. No key is needed, and nothing about the visitor is sent.
const RELEASES_API = 'https://api.github.com/repos/Oolab-labs/spritz/releases?per_page=100';
const RELEASES_PAGE = 'https://github.com/Oolab-labs/spritz/releases';

// The files people install, by the names the release carries (docs/releasing.md). Checksums and source are not here:
// fetching those is not somebody getting the app.
const KINDS = {
  mac: (name) => name.endsWith('.dmg'),
  macZip: (name) => name.endsWith('-mac.zip'),
  windows: (name) => name.endsWith('-setup.exe'),
  tv: (name) => name.endsWith('.ipk')
};

const published = (releases) => releases.filter((r) => !r.draft)
  .sort((a, b) => String(b.published_at).localeCompare(String(a.published_at)));

// The newest release that carries this kind of file. A release can be for one system only, so each is looked for alone.
function newest(releases, kind) {
  for (const rel of published(releases)) {
    const file = rel.assets.find((a) => KINDS[kind](a.name));
    if (file) return { url: file.browser_download_url, name: file.name, size: Math.round(file.size / 1048576) + ' MB', version: rel.tag_name.replace(/^v/, '') + (rel.prerelease ? ' (pre-release)' : '') };
  }
  return null;
}

// How often each kind of file was downloaded, per release and in all. null: the release has no such file.
function counts(releases) {
  const rows = published(releases).map((rel) => {
    const row = { version: rel.tag_name.replace(/^v/, ''), date: String(rel.published_at).slice(0, 10), total: 0 };
    for (const kind of Object.keys(KINDS)) {
      const files = rel.assets.filter((a) => KINDS[kind](a.name));
      row[kind] = files.length ? files.reduce((n, a) => n + a.download_count, 0) : null;
      row.total += row[kind] || 0;
    }
    return row;
  });
  const all = { total: 0 };
  for (const kind of Object.keys(KINDS)) all[kind] = rows.reduce((n, r) => n + (r[kind] || 0), 0);
  all.total = rows.reduce((n, r) => n + r.total, 0);
  return { rows, all };
}

// 'mac', 'windows' or null. iPads call themselves Macs, and have a touch screen where no Mac does.
function visitorSystem(nav) {
  const ua = String(nav.userAgent || '');
  if (/iPhone|iPad|Android/.test(ua)) return null;
  if (/Macintosh/.test(ua)) return nav.maxTouchPoints > 1 ? null : 'mac';
  return /Windows/.test(ua) ? 'windows' : null;
}

async function fetchReleases() {
  const res = await fetch(RELEASES_API);
  if (!res.ok) throw new Error('GitHub answered ' + res.status);
  return res.json();
}

if (typeof module !== 'undefined') module.exports = { newest, counts, visitorSystem, RELEASES_PAGE };
