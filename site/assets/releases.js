'use strict';
/* exported fetchReleases */

// What the pages know about Spritz's releases, read live from GitHub's public API: there is no build step and nothing to
// update by hand when a release is published. No key is needed, and nothing about the visitor is sent.
const RELEASES_API = 'https://api.github.com/repos/Oolab-labs/spritz/releases?per_page=100';

// The files people install, by the names the release carries (docs/releasing.md).
const KINDS = {
  mac: (name) => name.endsWith('.dmg'),
  windows: (name) => name.endsWith('-setup.exe')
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

// 'mac', 'windows' or null. iPads call themselves Macs, and have a touch screen where no Mac does.
function visitorSystem(nav) {
  const ua = String(nav.userAgent || '');
  if (/iPhone|iPad|Android/.test(ua)) return null;
  if (/Macintosh/.test(ua)) return nav.maxTouchPoints > 1 ? null : 'mac';
  return /Windows/.test(ua) ? 'windows' : null;
}

// Which install steps the download page shows. A Windows visitor gets the PC's, a Mac visitor the Mac's, and anyone else
// (a phone, Linux: reading ahead) both. Without a Windows file there is nothing to say about a PC.
function stepsShown(system, files) {
  const windows = !!files.windows && system !== 'mac';
  return { mac: !(windows && system === 'windows'), windows };
}

async function fetchReleases() {
  const res = await fetch(RELEASES_API);
  if (!res.ok) throw new Error('GitHub answered ' + res.status);
  return res.json();
}

if (typeof module !== 'undefined') module.exports = { newest, visitorSystem, stepsShown };
