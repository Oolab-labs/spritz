'use strict';
// Keep waiting / Stop on the "Nothing has arrived for a minute" card (mockup next/tv-next.html `waitstuck`). Focus
// starts on Keep waiting, so a stray OK does no harm. Left/Right choose and OK answers; Back keeps its usual
// press-twice-to-stop, and the media keys still work.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const W = require('../webos-receiver/waiting');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

test('the stuck card asks, instead of telling the viewer which key to press', () => {
  const v = W.view({ loading: true, playedOnce: true, download: { rate: 0, sources: 0, at: 100000 }, zeroSince: 30000, now: 100000 });
  assert.equal(v.kind, 'stuck');
  assert.equal(v.t2, 'No one is sharing this part of the film right now.');
  assert.equal(v.ask, true);
  assert.equal(W.view({ loading: true, playedOnce: true, download: { rate: 5e5, sources: 3, at: 100000 }, zeroSince: null, now: 100000 }).ask, false);
});

test('the remote: Left/Right choose, OK answers, anything else is not the card\'s', () => {
  assert.deepEqual(W.key('Right', 0), { focus: 1 });
  assert.deepEqual(W.key('Left', 1), { focus: 0 });
  assert.deepEqual(W.key('Left', 0), { focus: 0 });
  assert.deepEqual(W.key('Enter', 0), { choice: 'keep' });
  assert.deepEqual(W.key('Enter', 1), { choice: 'stop' });
  assert.equal(W.key('Back', 0), null, 'Back stays the two-press stop');
  assert.equal(W.key('Up', 0), null);
});

test('the TV wires it: buttons on the card, keys routed while it asks, Keep waiting restarts the minute', () => {
  assert.match(html, /<div class="acts" id="wait-acts" hidden><button id="wait-keep" type="button">Keep waiting<\/button><button id="wait-stop" type="button">Stop<\/button><\/div>/);
  assert.match(html, /if \(typeof waitAsking !== 'undefined' && waitAsking && !timingOpen && !trackMenu\) \{\n[^\n]*\n\s*var wk = SpritzWaiting\.key\(/);
  assert.match(html, /function keepWaiting\(\) \{\n\s*downloadZeroSince = Date\.now\(\);/);
  assert.match(html, /el\('wait-stop'\)\.addEventListener\('click', function \(\) \{ stop\(\); \}\);/);
  const keys = html.indexOf("if (typeof waitAsking !== 'undefined' && waitAsking && !timingOpen && !trackMenu) {"), media = html.indexOf('// Dedicated media keys always work');
  assert.ok(media > 0 && keys > media, 'the media keys come first');
});
