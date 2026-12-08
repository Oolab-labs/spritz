'use strict';
// The TV's in-page mark must be the same drawing as the Mac app's icon (2026-12-08: it was a hand-made
// CSS imitation from T1, and did not resemble the Mac's bubbles). One master, bubbles.js, draws the Mac
// icon, the webOS launcher icons and splash, and now the receiver's home-screen mark.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const page = fs.readFileSync(path.join(root, 'webos-receiver/index.html'), 'utf8');
const css = page.slice(page.indexOf('<style>'), page.indexOf('</style>'));

test('the receiver ships the bubbles master and loads it', () => {
  assert.ok(fs.existsSync(path.join(root, 'webos-receiver/bubbles.js')), 'webos-receiver/bubbles.js');
  assert.match(page, /<script src="bubbles\.js"><\/script>/);
});

test('the Mac icon, the launcher art and the page all read the one file', () => {
  for (const f of ['build/render-mac-icon.js', 'build/render-receiver-icons.js']) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    assert.match(src, /'webos-receiver', 'bubbles\.js'/, f);
  }
  assert.ok(!fs.existsSync(path.join(root, 'build/receiver-art/bubbles.js')), 'no second copy to drift');
});

test('the home-screen mark is drawn by bubbles.js, not imitated in CSS', () => {
  assert.doesNotMatch(css, /\.mark i\b/, 'no hand-drawn CSS bubbles');
  assert.match(page, /<canvas id="mark" class="mark"/);
  assert.match(page, /SpritzBubbles\.mark\(/);
});
