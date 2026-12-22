'use strict';
// A fatal error on the TV for the film being started must end the cast like a stop on the TV.
//
// Seen on the LG 2026-12-18: the TV failed while loading ("MEDIA_ELEMENT_ERROR: Format error") and went idle.
// The Mac believes an idle report only once the TV has confirmed holding this film (syncReceiverPlayback), and
// this film was never confirmed, so the window sat on "Playing on webOS TV" with nothing playing anywhere.
// A fatal error names its film (mediaId), so it needs no confirmation: bring the film back, paused, with a
// card that says the TV couldn't play it.
const withCastIcons = require('./helpers/cast-icon-stubs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), vm = require('vm');
const source = fs.readFileSync(require('path').join(__dirname, '../src/renderer/renderer.js'), 'utf8');
function fixture() {
  const calls = [], handlers = {}, classes = { add() {}, remove() {}, contains() { return false; }, toggle() {} };
  const element = { classList: classes, style: {}, querySelector: () => ({ classList: classes }), querySelectorAll: () => [], appendChild() {} };
  let complete;
  const ctx = { tellTvNext() {}, engine: 'mpv', sourceIntent: 1, st: { loaded: true, paused: true, currentTime: 8, duration: 180 },
    setPlaybackEngine: v => { ctx.engine = v; },
    soda: { receiver: { command: (id, cmd, arg) => { calls.push(['receiver', id, cmd, arg]); return new Promise(resolve => { complete = resolve; }); } },
      player: { pause: () => calls.push(['local', 'pause']), seek: t => calls.push(['local', 'seek', t]), play: () => calls.push(['local', 'play']) } },
    audioList: element, subList: element, document: { body: element, createElement: () => ({ classList: classes, dataset: {} }) }, castOverlay: element, castStop: {}, castBtn: element,
    btnAudio: element, btnSubs: element, controls: element, volSlider: {}, muteBtn: {}, seek: {},
    hideSpinner() {}, showPicker() {}, refreshCast() {}, setCastRoute() {}, castReached() {}, toast: t => calls.push(['toast', t]), handBack: (byUser, reloads, lost) => calls.push(['handBack', byUser, lost]), setCastOverlayState: s => calls.push(['overlay', s]), saveProgress() {}, noteRemoteTime() {},
    showIcon: icon => calls.push(['icon', icon]), updateRemoteTime: (t, d) => calls.push(['clock', t, d]),
    playpause: { addEventListener: (type, cb) => { handlers[type] = cb; } },
    icPlay: element, icReplay: element };
  vm.createContext(withCastIcons(ctx));
  vm.runInContext(source.slice(source.indexOf('let receiverSelection ='), source.indexOf('let receiverPending =')) +
    '\nthis.enter = enterReceiver; this.leave = leaveReceiver; this.sync = syncReceiverPlayback; this.control = receiverControl; this.targets = x => receiverTargets = x; this.continueOnReceiver = typeof continueOnReceiver === "function" ? continueOnReceiver : () => {}; this.failed = typeof receiverPlaybackFailed === "function" ? receiverPlaybackFailed : () => {}; this.active = () => activeReceiver;', ctx);
  vm.runInContext(source.slice(source.indexOf("playpause.addEventListener('click'"), source.indexOf("stopBtn.addEventListener('click'")), ctx);
  return { ctx, calls, handlers, complete: value => complete(value) };
}

const fatal = (mediaId) => ({ receiverId: 'lg', mediaId, fatal: true, code: 4, message: 'MEDIA_ELEMENT_ERROR: Format error' });

test('a fatal error while the TV is still loading this film brings it back to the Mac', () => {
  const f = fixture(); f.ctx.enter({ id: 'lg', name: 'webOS TV' }, 'film');
  f.ctx.failed(fatal('film'));
  assert.equal(f.ctx.engine, 'mpv', 'the window stayed on the TV');
  assert.deepEqual(f.calls.filter(c => c[0] === 'local').slice(-2), [['local', 'pause'], ['local', 'seek', 8]]);
  assert.deepEqual(f.calls.filter(c => c[0] === 'handBack'), [['handBack', false, 'failed']], 'the card must say the TV could not play it');
});

test('a fatal error that arrives before the switch to the TV completes still brings the film back', () => {
  const f = fixture();
  f.ctx.failed(fatal('film'));                       // the TV failed before receiver:play answered
  f.ctx.enter({ id: 'lg', name: 'webOS TV' }, 'film');
  assert.equal(f.ctx.engine, 'mpv');
  assert.deepEqual(f.calls.filter(c => c[0] === 'handBack'), [['handBack', false, 'failed']]);
});

test('an error about another film does not end this cast', () => {
  const f = fixture();
  f.ctx.failed(fatal('old-film'));                   // early, but about something else
  f.ctx.enter({ id: 'lg' }, 'film');
  assert.equal(f.ctx.engine, 'receiver');
  f.ctx.failed(fatal('older-film'));                 // late, about something else
  assert.equal(f.ctx.engine, 'receiver');
  f.ctx.failed(Object.assign(fatal('film'), { fatal: false })); // not fatal: autoplay refusal arrives this way
  assert.equal(f.ctx.engine, 'receiver');
  assert.equal(f.calls.filter(c => c[0] === 'handBack').length, 0);
});

test('starting a receiver cast resets the overlay, so a failed cast does not mark the next one', () => {
  const f = fixture(); f.ctx.enter({ id: 'lg' }, 'film');
  assert.deepEqual(f.calls.filter(c => c[0] === 'overlay').at(-1), ['overlay', 'playing']);
});
