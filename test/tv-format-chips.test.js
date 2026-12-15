'use strict';
// Format chips in the TV's controls (mockup next/tv-next.html `hdrchip`): shown with the controls for the whole film,
// where the start notice (#211) shows for 3 s only. The picture chip comes from what the Mac said it sent; the size from
// the picture the TV is decoding. No audio chip: the Mac does not send channel counts yet.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const P = require('../webos-receiver/picture-format');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

test('chips: size, then the picture the Mac sent', () => {
  assert.deepEqual(P.chips('hdr10', 3840, 2160), ['4K', 'HDR10']);
  assert.deepEqual(P.chips('hdr10', 3840, 1606), ['4K', 'HDR10'], 'a scope 4K film');
  assert.deepEqual(P.chips('sdr-converted', 1920, 1080), ['1080p', 'HDR10 → SDR']);
  assert.deepEqual(P.chips(null, 1920, 800), ['1080p'], 'a scope 1080p film');
  assert.deepEqual(P.chips(null, 1280, 720), ['720p']);
  assert.deepEqual(P.chips(null, 640, 360), [], 'nothing worth naming');
  assert.deepEqual(P.chips(null, 0, 0), [], 'not decoding yet');
  assert.deepEqual(P.chips('something-else', 1920, 1080), ['1080p']);
});

test('the controls carry them, text only, and a new film clears them', () => {
  assert.match(html, /<div class="metarow"><div id="state-label" class="eyebrow"><\/div><div id="chips"><\/div><\/div>/);
  assert.match(html, /function paintChips\(\)/);
  assert.match(html, /if \(name === 'playing'\) \{ if \(!startSawPlaying\) showPictureFormat\(\); startSawPlaying = true; paintChips\(\);/);
  assert.match(html, /media\.picture = m\.picture \|\| null;\n\s*if \(typeof paintChips === 'function'\) paintChips\(\);/);
  const fn = html.slice(html.indexOf('function paintChips()'), html.indexOf('\n}\n', html.indexOf('function paintChips()')));
  assert.doesNotMatch(fn, /innerHTML/);
});
