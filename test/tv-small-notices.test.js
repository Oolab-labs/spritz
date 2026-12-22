'use strict';
// Small notices (mockups next-ui `autoplay`, `resumefail`, `switchaudio`). A TV that refused to start the film showed a
// pause glyph and no words; a resume that failed played from 0:00 without a word; switching audio said "Loading
// Show.S01E02.mp4", which reads as a restart. Each now says what happened.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { tv, film, said } = require('./helpers/tv-page');
const N = require('../webos-receiver/notices');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const fmt = (s) => s === 2530 ? '42:10' : String(s);

test('the words', () => {
  assert.deepEqual(N.autoplayBlocked(), { icon: 'play', t1: 'Press OK to play', t2: 'This TV didn’t start the film by itself', ms: 0 });
  assert.deepEqual(N.resumeFailed(2530, fmt), { icon: 'warn', t1: 'Couldn’t resume at 42:10', t2: 'Started from the beginning instead', ms: 8000 });
  assert.equal(N.resumeFailed(0, fmt), null, 'a start at 0 has nothing to report');
  assert.equal(N.loadingLine({ started: true, title: 'Show.S01E02.mp4' }), 'Loading Show.S01E02.mp4');
  assert.equal(N.loadingLine({ started: false, title: 'Show.S01E02.mp4' }), 'Starting Show.S01E02.mp4');
  assert.equal(N.loadingLine({ started: true, title: 'x', audio: 'Japanese' }), 'Switching to Japanese audio…');
});

test('the TV shows them where it happens', () => {
  assert.match(html, /<script src="notices\.js"><\/script>/);
  const t = tv(); film(t); t.run('showToast(SpritzNotices.autoplayBlocked())');
  assert.deepEqual([said(t), t.el('note-ic').textContent], [['Press OK to play', 'This TV didn’t start the film by itself'], '!']);
  t.tick(60000); assert.ok(said(t), 'it stays until the film plays'); t.v.L.playing.forEach((f) => f({})); assert.equal(said(t), null);
  const auto = html.slice(html.indexOf("code: 'autoplay-blocked'") - 400, html.indexOf("code: 'autoplay-blocked'"));
  assert.match(auto, /showToast\(SpritzNotices\.autoplayBlocked\(\)\)/);
  const resume = html.slice(html.indexOf("code: 'startup-position'") - 300, html.indexOf("code: 'startup-position'"));
  assert.match(resume, /showToast\(SpritzNotices\.resumeFailed\(media\.startSec, hhmmss\)\); showUi\(\);/);
  assert.match(html, /if \(name === 'playing'\) \{ if \(!startSawPlaying\) showPictureFormat\(\); startSawPlaying = true; paintChips\(\); checkPendingStart\(\); if \(typeof clearToast === 'function'\) clearToast\('play'\); switchingAudio = null; \}/);
  const sel = html.slice(html.indexOf('function selectMediaTrack('), html.indexOf('function selectMediaTrack(') + 900);
  assert.match(sel, /switchingAudio = chosen\.lang && chosen\.lang !== 'und' \? SpritzTrackMenu\.label\(chosen\) : true;/);
  assert.match(html, /el\('loading-line'\)\.textContent = SpritzNotices\.loadingLine\(\{ started: startSawPlaying, title: /);
});

// Found loading the combined page in Chrome (2026-12-15): a track with no language read "Switching to Track audio…",
// and with the Mac's real titles "Switching to Audio 2 audio…". Only a language goes in the sentence.
test('switching to a track with no language says so plainly', () => {
  assert.equal(N.loadingLine({ started: true, title: 'x', audio: true }), 'Switching audio…');
  const sel = html.slice(html.indexOf('function selectMediaTrack('), html.indexOf('function selectMediaTrack(') + 900);
  assert.match(sel, /switchingAudio = chosen\.lang && chosen\.lang !== 'und' \? SpritzTrackMenu\.label\(chosen\) : true;/);
});
