'use strict';
// The webOS screensaver dims only our on-screen controls (LG screensaver guide, type 2; docs review L2,
// scope SCOPE-tv-platform-2026-12-21 item 8): a film paused with the controls up is no longer covered by the
// TV's own screensaver after its default timeout, and the timeout becomes 30 min.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '../webos-receiver');
const info = JSON.parse(fs.readFileSync(path.join(DIR, 'appinfo.json'), 'utf8'));
const page = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');

test('appinfo asks for the OSD-only screensaver', () => {
  assert.deepEqual(info.screenSaverProperties, { preferredType: 2 });
});

// LG FAQ: a border, transform or transparency on the video or its ancestors breaks full-screen detection, and
// then the screensaver can start during playback.
test('the video and its stage stay full screen with no transform or border', () => {
  const css = page.slice(page.indexOf('<style>'), page.indexOf('</style>'));
  const rule = (sel) => { const m = new RegExp('(^|\\n)\\s*' + sel.replace('#', '\\#') + ' \\{([^}]*)\\}').exec(css); assert.ok(m, sel); return m[2]; };
  assert.match(rule('#stage'), /position: fixed; inset: 0;/);
  assert.match(rule('video'), /width: 100%; height: 100%;/);
  for (const sel of ['#stage', 'video']) assert.doesNotMatch(rule(sel), /transform|border|opacity/, sel);
});
