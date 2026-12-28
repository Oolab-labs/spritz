'use strict';

// The website's download buttons and numbers page, against releases shaped as GitHub's API gives them.
const test = require('node:test');
const assert = require('node:assert');
const { newest, counts, visitorSystem } = require('../site/assets/releases.js');
const build = require('../package.json').build;

const file = (name, download_count = 0) => ({ name, download_count, size: 200 * 1048576, browser_download_url: 'https://example.test/' + name });
const release = (tag, published_at, assets, more = {}) => ({ tag_name: tag, published_at, prerelease: true, draft: false, assets, ...more });

const rc21 = release('v2.0.0-rc.21', '2026-12-01T00:00:00Z', [
  file('SHA256SUMS', 50), file('Spritz-2.0.0-rc.21-arm64-mac.zip', 8), file('Spritz-2.0.0-rc.21-arm64.dmg', 4),
  file('Spritz-2.0.0-rc.21-corresponding-source.tar', 9), file('com.spritz.receiver_0.7.0_all.ipk', 1)]);
const windowsName = build.win.artifactName || build.nsis.artifactName;
const setup = windowsName.replace('${productName}', 'Spritz').replace('${version}', '2.0.0-beta.1').replace('${arch}', 'x64').replace('${ext}', 'exe');
const beta = release('v2.0.0-beta.1', '2026-12-20T00:00:00Z', [file(setup, 7), file('SHA256SUMS', 3)]);

test('each system gets the newest release that has a file for it', () => {
  const releases = [release('v3', '2026-12-30T00:00:00Z', [file('Spritz-3-arm64.dmg')], { draft: true }), rc21, beta];
  assert.strictEqual(newest(releases, 'mac').name, 'Spritz-2.0.0-rc.21-arm64.dmg');
  assert.strictEqual(newest(releases, 'mac').version, '2.0.0-rc.21 (pre-release)');
  assert.strictEqual(newest(releases, 'windows').name, setup, 'the name package.json gives the installer');
  assert.strictEqual(newest([rc21], 'windows'), null);
});

test('the numbers count installers, not checksums and source', () => {
  const { rows, all } = counts([rc21, beta]);
  assert.deepStrictEqual(rows.map((r) => [r.version, r.mac, r.macZip, r.windows, r.tv, r.total]),
    [['2.0.0-beta.1', null, null, 7, null, 7], ['2.0.0-rc.21', 4, 8, null, 1, 13]]);
  assert.deepStrictEqual(all, { total: 20, mac: 4, macZip: 8, windows: 7, tv: 1 });
});

test('a download starts by itself only where there is an app for the system', () => {
  const on = (userAgent, maxTouchPoints = 0) => visitorSystem({ userAgent, maxTouchPoints });
  assert.strictEqual(on('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'mac');
  assert.strictEqual(on('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), null, 'an iPad');
  assert.strictEqual(on('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10), 'windows');
  assert.strictEqual(on('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)'), null);
  assert.strictEqual(on('Mozilla/5.0 (X11; Linux x86_64)'), null);
});
