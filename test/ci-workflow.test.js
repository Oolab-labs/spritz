'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8');

// electron-builder skips code signing on pull-request builds unless told otherwise, which left the staged
// app with Electron's stock (now invalid) signature, and verify-package rightly refused it: the first CI run
// on the public pull request failed with "the app bundle signature does not verify". The build is signed ad
// hoc (identity "-"), so there is no certificate or secret to protect.
test('the package job signs the staged app on pull requests too', () => {
  const step = yml.slice(yml.indexOf('- name: Stage the app and verify its contents'));
  assert.ok(step.length > 100, 'the step exists');
  const head = step.slice(0, step.indexOf('run:'));
  assert.ok(/env:\s*\n\s+CSC_FOR_PULL_REQUEST: ['"]?true['"]?/.test(head), 'CSC_FOR_PULL_REQUEST is set on the step that builds');
});

test('the signing identity really is ad hoc, which is what makes that safe', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.strictEqual(pkg.build.mac.identity, '-');
  assert.ok(!/CSC_LINK|CSC_KEY_PASSWORD|APPLE_ID/.test(yml), 'no signing secret is exposed to the workflow');
});

// The package verifier requires the licence texts inside the app, and extraResources maps dist-licenses into it,
// so the job has to build them before electron-builder runs (it calls electron-builder directly, not npm run dist).
test('the package job collects the licence files before it builds', () => {
  const step = yml.slice(yml.indexOf('- name: Stage the app and verify its contents'));
  assert.ok(step.indexOf('node build/collect-licenses.js') > 0, 'collect-licenses runs');
  assert.ok(step.indexOf('node build/collect-licenses.js') < step.indexOf('npx electron-builder'), 'and before electron-builder');
});

test('npm run dist collects them too', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.ok(pkg.scripts.dist.includes('node build/collect-licenses.js'));
  assert.ok(pkg.build.extraResources.some((r) => r.from === 'dist-licenses' && r.to === 'licenses'));
});

// CI installs with --ignore-scripts, which skips Electron's own download, so node_modules/electron/dist (where the
// Electron and Chromium licence files live) does not exist until something fetches it. The first run with the
// licence collector failed with "Electron LICENSE not found".
test('the package job fetches the Electron distribution before it collects licences', () => {
  const step = yml.slice(yml.indexOf('- name: Stage the app and verify its contents'));
  const install = step.indexOf('node node_modules/electron/install.js');
  assert.ok(install > 0, 'the Electron distribution is fetched');
  assert.ok(install < step.indexOf('node build/collect-licenses.js'), 'before collect-licenses');
});

// 2026-12-08: a morning of merges queued ~14 CI runs, each needing macOS runners, while GitHub's arm64 pool was
// short. Runs for commits that a newer push had already replaced sat in the queue ahead of the one that mattered,
// and the newest main commit waited over an hour. A newer push to the same PR or branch now cancels the older run.
test('a newer push cancels the older run for the same PR or branch', () => {
  const top = yml.slice(0, yml.indexOf('\njobs:'));
  assert.ok(/\nconcurrency:\s*\n/.test(top), 'workflow-level concurrency');
  assert.ok(/group:.*github\.event\.pull_request\.number\s*\|\|\s*github\.ref/.test(top), 'grouped per PR, else per branch');
  assert.ok(/cancel-in-progress:\s*true/.test(top), 'older runs are cancelled');
});

// 2026-12-08: the package job is the only one that needs an Apple Silicon runner, and GitHub's arm64 pool was short
// all day, so every PR waited on it, including renderer, TV-app and test-only PRs that cannot change what a package
// contains. It now runs on PRs only when they touch something that can (and always on main, release branches and
// manual runs).

test('the package job runs on a PR only when the PR touches what a package contains', () => {
  const pkg = yml.slice(yml.indexOf('\n  package:'));
  assert.ok(/needs:\s*changes/.test(pkg), 'package waits for the change check');
  assert.ok(/if:.*github\.event_name != 'pull_request' \|\| needs\.changes\.outputs\.package == 'true'/.test(pkg), 'skipped on unrelated PRs, always run otherwise');
  assert.ok(/!cancelled\(\)/.test(pkg.slice(0, pkg.indexOf('steps:'))), 'still runs on pushes, where the change check is skipped');
  const changes = yml.slice(yml.indexOf('\n  changes:'), yml.indexOf('\n  package:'));
  for (const p of ['native/', 'build/', 'vendor/', '\\.github/workflows/', 'package(-lock)?\\.json', 'webos-receiver/appinfo\\.json', 'THIRD_PARTY_NOTICES\\.md', 'LICENSE'])
    assert.ok(changes.includes(p), 'the change check covers ' + p);
  assert.ok(/release\/\*/.test(changes), 'release branches always build the package');
});

test('the change check does not paste a PR branch name into a shell script', () => {
  const changes = yml.slice(yml.indexOf('\n  changes:'), yml.indexOf('\n  package:'));
  const runs = [...changes.matchAll(/run: \|([\s\S]*?)(?=\n {6}- |\n {2}\S|$)/g)].map((m) => m[1]).join('\n');
  assert.ok(runs.length > 0, 'the check has a script');
  assert.ok(!/\$\{\{\s*github\.(head_ref|event\.pull_request\.(head|title))/.test(runs), 'branch names reach the script only through env');
});
