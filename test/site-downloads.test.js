'use strict';

// The website's download buttons, against releases shaped as GitHub's API gives them.
const test = require('node:test');
const assert = require('node:assert');
const { newest, visitorSystem } = require('../site/assets/releases.js');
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

test('a download starts by itself only where there is an app for the system', () => {
  const on = (userAgent, maxTouchPoints = 0) => visitorSystem({ userAgent, maxTouchPoints });
  assert.strictEqual(on('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'mac');
  assert.strictEqual(on('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), null, 'an iPad');
  assert.strictEqual(on('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10), 'windows');
  assert.strictEqual(on('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)'), null);
  assert.strictEqual(on('Mozilla/5.0 (X11; Linux x86_64)'), null);
});

// Under the download are the steps for getting it open. They were the Mac's only, so a Windows visitor would have been
// handed an installer and told to drag it to Applications.
test('the steps under the download are the ones for the visitor\'s system', () => {
  const { stepsShown } = require('../site/assets/releases.js');
  const both = { mac: newest([rc21, beta], 'mac'), windows: newest([rc21, beta], 'windows') };
  const macOnly = { mac: both.mac, windows: null };
  assert.deepStrictEqual(stepsShown('windows', both), { mac: false, windows: true });
  assert.deepStrictEqual(stepsShown('mac', both), { mac: true, windows: false });
  assert.deepStrictEqual(stepsShown(null, both), { mac: true, windows: true }, 'a phone or Linux: someone reading ahead for either');
  assert.deepStrictEqual(stepsShown('windows', macOnly), { mac: true, windows: false }, 'no Windows file: nothing about a PC');
  assert.deepStrictEqual(stepsShown(null, macOnly), { mac: true, windows: false });
});

test('the download page carries both sets of steps, the Windows ones hidden until a Windows file is found', () => {
  const fs = require('fs'), path = require('path');
  const page = fs.readFileSync(path.join(__dirname, '..', 'site', 'download', 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(__dirname, '..', 'site', 'assets', 'download.js'), 'utf8');
  const tag = (id) => (page.match(new RegExp('<section[^>]*id="' + id + '"[^>]*>')) || [''])[0];
  assert.ok(tag('steps-mac'), 'the Mac steps');
  assert.doesNotMatch(tag('steps-mac'), /hidden/);
  assert.match(tag('steps-windows'), /hidden/, 'as served, before any release is read');
  const windows = page.slice(page.indexOf('id="steps-windows"'));
  // The words Windows itself shows, which are also the README's (test/release-docs-pairing.test.js).
  for (const said of ['Windows protected your PC', 'More info', 'Run anyway', 'private networks']) assert.ok(windows.includes(said), said);
  assert.match(script, /stepsShown\(/, 'the page asks which steps to show');
});

test('the home page has Windows words for what its top says about the Mac, and they are put in only for a Windows visitor', () => {
  const fs = require('fs'), path = require('path');
  const page = fs.readFileSync(path.join(__dirname, '..', 'site', 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(__dirname, '..', 'site', 'assets', 'site.js'), 'utf8');
  const top = page.slice(page.indexOf('class="wrap intro"'), page.indexOf('class="wrap shot"'));
  const windowsWords = [...top.matchAll(/data-windows="([^"]*)"/g)].map((m) => m[1]);
  assert.strictEqual(windowsWords.length, 5, 'system, chip, headline, what it does, what it needs');
  for (const words of windowsWords) assert.doesNotMatch(words, /\bMac\b|macOS|Apple/, words);
  assert.match(script, /if \(onWindows\) \{[^}]*\[data-windows\]/, 'only when the visitor is on Windows and there is a Windows file');
  assert.match(page, /<span id="install-windows" hidden>/, 'the Install section points a Windows visitor at the steps, once there is a file');
});
