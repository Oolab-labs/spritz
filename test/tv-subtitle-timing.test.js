'use strict';
// Subtitle timing from the remote (mockups next/tv-next.html `subtimingentry`, `subtiming`). While a subtitle track
// is on, the Subtitles list ends with a "Timing" row showing the current offset. It opens a small panel bottom-left:
// Left and Right move subtitles 0.1 s earlier or later while the film keeps playing; OK keeps, Back undoes. The TV
// draws these subtitles from cue lists it loaded itself, so it shifts them itself. Per film, on the TV only for now.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const T = require('../webos-receiver/subtitle-timing');
const M = require('../webos-receiver/track-menu');
const MT = require('../webos-receiver/media-tracks');

test('steps of 0.1 s, no float drift, clamped to ±30 s', () => {
  let d = 0;
  for (let i = 0; i < 3; i++) d = T.step(d, 1);
  assert.equal(d, 0.3);
  assert.equal(T.step(0.1, -1), 0);
  assert.equal(T.step(30, 1), 30);
  assert.equal(T.step(-30, -1), -30);
});

test('labels', () => {
  assert.equal(T.label(0), '0.0 s');
  assert.equal(T.label(0.4), '+0.4 s');
  assert.equal(T.label(-1.2), '−1.2 s');
  assert.equal(T.number(0.4), '+0.4');
});

test('apply shifts from each cue’s own base, so it can be undone exactly', () => {
  const cues = [{ startTime: 10, endTime: 12 }, { startTime: 0.05, endTime: 1 }];
  T.apply(cues, 0.4);
  assert.deepEqual(cues.map((c) => [c.startTime, c.endTime]), [[10.4, 12.4], [0.45, 1.4]]);
  T.apply(cues, -0.3);
  assert.deepEqual(cues.map((c) => [+c.startTime.toFixed(3), +c.endTime.toFixed(3)]), [[9.7, 11.7], [0, 0.7]], 'never before 0');
  T.apply(cues, 0);
  assert.deepEqual(cues.map((c) => [c.startTime, c.endTime]), [[10, 12], [0.05, 1]], 'back to where it started');
});

test('the Subtitles list offers Timing only when asked, as its last row', () => {
  const tracks = [{ id: 's1', lang: 'en', title: 'English', selected: true }];
  const plain = M.open('subtitle', tracks);
  assert.equal(plain.items.some((i) => i.timing), false);
  const withTiming = M.open('subtitle', tracks, { timing: '+0.4 s' });
  const last = withTiming.items[withTiming.items.length - 1];
  assert.equal(last.timing, true);
  assert.equal(M.label(last), 'Timing'); // in the Subtitles panel, so not "Subtitle timing" (design 2026-12-22)
  assert.equal(M.detail(last), '+0.4 s');
  assert.equal(M.open('audio', tracks, { timing: '+0.4 s' }).items.some((i) => i.timing), false, 'never in Audio');
  assert.equal(M.refresh(withTiming, tracks, { timing: '0.0 s' }).items.slice(-1)[0].timing, true);
});

test('a cue carried from an old track to its replacement keeps its base', () => {
  const cue = { startTime: 5.4, endTime: 7.4, text: 'Hi', spritzBase: { s: 5, e: 7 } };
  const added = [];
  const oldNode = { track: { activeCues: [cue] } }, newNode = { track: { cues: [], addCue: (c) => added.push(c) } };
  function Cue(s, e, t) { this.startTime = s; this.endTime = e; this.text = t; }
  MT.carryActiveCues({ currentTime: 6 }, oldNode, newNode, Cue);
  assert.deepEqual(added[0].spritzBase, { s: 5, e: 7 });
});

const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
test('the TV wires it', () => {
  assert.match(html, /<script src="subtitle-timing\.js"><\/script>/);
  assert.match(html, /<div id="nudge" class="card" hidden role="dialog"/);
  assert.match(html, /media\.subDelay = typeof m\.subDelay === 'number' \? m\.subDelay : 0;/); // a new film starts with the Mac's remembered delay, or none (receiver-sub-delay-sync.test.js)
  assert.equal((html.match(/applySubtitleDelayTo\((node|track)\);/g) || []).length, 2, 'both kinds of subtitle track get the offset when they load');
  assert.match(html, /if \(timingOpen\) \{/);
  // Sheet A (2026-12-21): the menu options carry Timing along with "your languages".
  assert.match(html, /SpritzTrackMenu\.open\(kind, kind === 'audio' \? trackInventory\.audio : trackInventory\.subtitles, trackMenuOptions\(\)\)/);
  assert.match(html, /function trackMenuOptions\(\) \{\n  var o = timingOption\(\) \|\| \{\};/);
});

// Review 2026-12-15 (bug 4): the TV capped at ±10 s while the Mac, the protocol and the per-folder memory allow ±30, so
// a 15 s delay from the Mac jumped to 10 on the first press.
test('the TV allows the same ±30 s as the Mac', () => {
  const T = require('../webos-receiver/subtitle-timing');
  const D = require('../src/main/receiver-sub-delay');
  assert.equal(T.step(15, 1), 15.1);
  assert.equal(T.step(30, 1), 30);
  assert.equal(T.step(-30, -1), -30);
  assert.equal(D.forLoad({ subDelay: 25 }), 25);
});
