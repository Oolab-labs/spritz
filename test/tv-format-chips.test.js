'use strict';
// The picture's format in the TV's controls (mockup next/tv-next.html `hdrchip`): shown with the controls for the whole film,
// where the start notice (#211) shows for 3 s only. The picture chip comes from what the Mac said it sent; the size from
// the picture the TV is decoding. No audio chip: the Mac does not send channel counts yet.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { tv, film } = require('./helpers/tv-page');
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

test('the small line under the title carries them, and a new film clears them', () => {
  assert.match(html, /<div class="phead"><div id="title"><\/div><div id="chips"><\/div><\/div>/);
  const t = tv(); film(t); t.v.videoWidth = 1920; t.v.videoHeight = 1080; t.run("media.picture = 'sdr-converted'; paint()");
  assert.equal(t.el('chips').textContent, '1080p · HDR10 → SDR');
  t.v.ended = t.v.paused = true; t.run('paint()'); assert.equal(t.el('chips').textContent, 'Finished · 1080p · HDR10 → SDR');
  t.v.ended = false; t.v.videoWidth = t.v.videoHeight = 0; film(t, 'm2'); assert.equal(t.el('chips').textContent, '');
  Object.assign(t.v, { videoWidth: 1280, videoHeight: 720 }); t.v.L.playing.forEach((f) => f({})); assert.equal(t.el('chips').textContent, '720p', 'the size is known once it plays');
  assert.match(html, /media\.picture = m\.picture \|\| null;\n\s*if \(typeof paintChips === 'function'\) paintChips\(\);/);
  const fn = html.slice(html.indexOf('function paintChips()'), html.indexOf('\n}\n', html.indexOf('function paintChips()')));
  assert.doesNotMatch(fn, /innerHTML/);
});
