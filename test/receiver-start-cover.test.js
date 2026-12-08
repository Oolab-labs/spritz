'use strict';
// rc.19 audit #1 (measured on the LG 2026-12-08, 3 of 3 loads and on an audio change): an HLS-remuxed
// film starts at the live edge of its growing EVENT playlist and played about 7–8 s of the wrong part
// of the film — picture and sound, loading ring hidden — before start-seek moved it to startSec.
// Until the start position is settled, the viewer must see the loading ring, not the wrong scene.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const SpritzLoading = require('../webos-receiver/loading.js');
const SpritzStartSeek = require('../webos-receiver/start-seek.js');

function page() {
  const classes = new Set();
  const video = {
    currentTime: NaN, seeking: false, paused: false, readyState: 4, muted: false,
    seekable: { length: 1, start: () => 0, end: () => 600 },
    classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) },
  };
  const sent = [];
  const ctx = {
    video, SpritzStartSeek, Date,
    media: { id: 'film', autoplay: true, epoch: 1 },
    startWanted: null, startAttempts: 0, startSawPlaying: false, startLastAction: null,
    startCheckSince: null, startResumeCheck: null,
    startDiagnostic() {}, send: (t, m) => sent.push([t, m]),
  };
  vm.createContext(ctx);
  const a = source.indexOf('var startCovered = false;');
  const b = source.indexOf('function requestPlayback(');
  vm.runInContext(source.slice(a, b), ctx);
  const covered = () => video.muted === true && classes.has('starting');
  return { ctx, video, covered, sent };
}

test('while the player is at the live edge, the film is muted and hidden; it shows once it reaches the start', () => {
  const p = page();
  p.ctx.beginPendingStart(21);
  assert.ok(p.covered(), 'not covered from the load');
  p.video.currentTime = 125;                       // first `playing`: the live edge, not 0:21
  p.ctx.startSawPlaying = true;
  p.ctx.checkPendingStart();
  assert.ok(p.covered(), 'the wrong scene was visible and audible');
  p.video.currentTime = 21.4;                      // the correction landed
  p.ctx.checkPendingStart();
  assert.equal(p.video.muted, false);
  assert.equal(p.video.classList.contains('starting'), false);
});

test('a stop or a new film uncovers; giving up uncovers rather than leaving a black, silent film', () => {
  const p = page();
  p.ctx.beginPendingStart(21);
  p.ctx.cancelPendingStart('stop');
  assert.equal(p.covered(), false, 'cancel');
  p.ctx.beginPendingStart(21);
  p.video.currentTime = 125;
  p.ctx.startAttempts = SpritzStartSeek.START_MAX_ATTEMPTS;
  p.ctx.checkPendingStart();
  assert.equal(p.covered(), false, 'exhausted');
});

test('the loading ring counts a pending start as loading, even with data buffered', () => {
  assert.equal(SpritzLoading.loading({ wantPlay: true, readyState: 4, starting: true }), true);
  assert.equal(SpritzLoading.loading({ wantPlay: true, readyState: 4 }), false);
  const poller = source.slice(source.indexOf('var loadingSince = 0;'), source.indexOf('/* The version comes from appinfo.json'));
  assert.match(poller, /starting:/, 'the page does not tell loading.js a start is pending');
});

test('the cover is CSS on the video, not a display change that would reset the player', () => {
  const css = source.slice(source.indexOf('<style>'), source.indexOf('</style>'));
  assert.match(css, /video\.starting\s*\{[^}]*opacity:\s*0/);
});
