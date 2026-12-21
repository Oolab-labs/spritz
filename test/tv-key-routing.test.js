'use strict';
// Review 2026-12-15 (bugs 5 and 6), run over the TV's real key handler.
// - Hovering a button with the Magic Remote moves real focus; OK must do what the FOCUSED button says, on the removed
//   card and on the stuck card (it acted on a remembered index, so OK on a hovered "Keep waiting" could Stop).
// - The stuck card must not take the remote from an open subtitle-timing panel or track sheet.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

function tv(extra) {
  const elements = {}, document = { activeElement: null }, calls = [];
  function element(id) {
    return elements[id] || (elements[id] = { id, children: [], hidden: true, style: {}, classList: { add() {}, remove() {}, toggle() {} },
      focus() { document.activeElement = this; }, blur() { document.activeElement = null; },
      appendChild(c) { this.children.push(c); }, addEventListener() {}, setAttribute() {}, set innerHTML(_) { this.children = []; } });
  }
  document.createElement = () => element('');
  let keydown;
  document.addEventListener = (type, fn) => { if (type === 'keydown') keydown = fn; };
  const ctx = Object.assign({
    SpritzTrackMenu: require('../webos-receiver/track-menu'), SpritzWaiting: require('../webos-receiver/waiting'),
    SpritzSubtitleTiming: require('../webos-receiver/subtitle-timing'),
    document, el: element, media: { id: 'film', subDelay: 0 }, window: {}, upNextUp: false,
    video: { paused: false, ended: false, textTracks: [], querySelectorAll: () => [] }, pendingMetadataLoad: null, filmDuration: () => 0, filmTime: (t) => t, bufferedUntil: () => 0,
    setTimeout: () => 0, clearTimeout() {}, uiTimer: null, selectMediaTrack() {}, requestPlayback() {}, showUi() {},
    rmOverUp: false, rmFocus: 0, waitAsking: false, waitFocus: 0,
    stop: () => calls.push('stop'), keepWaiting: () => calls.push('keep'),
    pairAgainOverFilm: () => calls.push('pair'), hideRemovedOver: () => calls.push('later'),
    applySubtitleDelay: () => calls.push('delay'), paintTiming() {}
  }, extra || {});
  vm.createContext(ctx);
  vm.runInContext(html.slice(html.indexOf('var trackInventory ='), html.indexOf('\nfunction selectMediaTrack')) +
    html.slice(html.indexOf('/* ---- overlay'), html.indexOf('/* appinfo disables')), ctx);
  const key = (code) => keydown({ keyCode: code, target: document.activeElement, preventDefault() {}, stopPropagation() {} });
  return { ctx, calls, key, element, document };
}

test('removed card: OK does what the focused button says, after a hover', () => {
  const t = tv(); t.ctx.rmOverUp = true; t.ctx.rmFocus = 0;
  t.element('rm-pair').focus(); // the pointer hovered Pair again
  t.key(13);
  assert.deepEqual(t.calls, ['pair']);
  const u = tv(); u.ctx.rmOverUp = true; u.ctx.rmFocus = 1;
  u.element('rm-later').focus(); // hovered Not now after Right
  u.key(13);
  assert.deepEqual(u.calls, ['later']);
});

test('stuck card: OK on a hovered Keep waiting keeps waiting, never stops', () => {
  const t = tv(); t.ctx.waitAsking = true; t.ctx.waitFocus = 1; // Right had moved to Stop
  t.element('wait-keep').focus(); // then the pointer hovered Keep waiting
  t.key(13);
  assert.deepEqual(t.calls, ['keep']);
});

test('the stuck card does not take Left/Right/OK from an open timing panel', () => {
  const t = tv(); t.ctx.waitAsking = true; t.ctx.timingOpen = true;
  t.key(39);
  assert.equal(t.ctx.media.subDelay, 0.1, 'Right moved the subtitles');
  assert.deepEqual(t.calls, [], 'the card neither kept waiting nor stopped');
});

test('the stuck card does not take focus from an open panel when it starts asking', () => {
  const src = html.slice(html.indexOf('function setWaitAsking'), html.indexOf('\n}\n', html.indexOf('function setWaitAsking')) + 3);
  for (const open of [{ timingOpen: true }, { trackMenu: { kind: 'audio' } }]) {
    const t = tv();
    vm.runInContext(src, t.ctx);
    Object.assign(t.ctx, open); // after the slice, which declares both
    t.element('timing-panel-row').focus();
    t.ctx.setWaitAsking(true);
    assert.equal(t.document.activeElement.id, 'timing-panel-row', JSON.stringify(open));
  }
});

// Streaming assessment 2026-12-21, X1: the Episodes list is a panel like the other two. While it is open the card waits.
test('the stuck card does not take Up/Down/Left/Right/OK from the open Episodes list', () => {
  const t = tv(); t.ctx.waitAsking = true;
  const used = []; t.ctx.epMenu = { index: 1 }; t.ctx.episodesKey = (k) => { used.push(k); return true; };
  t.key(39); t.key(13); // Right then OK stopped the film; OK alone answered Keep waiting
  assert.deepEqual(used, ['ok'], 'OK picks the episode');
  assert.deepEqual(t.calls, [], 'the film is neither stopped nor told to keep waiting');
});
test('the stuck card does not take focus from the open Episodes list, and gets the remote once it closes', () => {
  const src = html.slice(html.indexOf('function setWaitAsking'), html.indexOf('\n}\n', html.indexOf('function setWaitAsking')) + 3);
  const t = tv(); vm.runInContext(src, t.ctx);
  const row = t.element('row'); row.focus();
  t.ctx.epMenu = { index: 1 }; t.ctx.setWaitAsking(true);
  assert.equal(t.document.activeElement, row, 'the list keeps its row focused');
  t.ctx.epMenu = null; t.key(39); t.key(13);
  assert.deepEqual(t.calls, ['stop'], 'with the list closed, Right then OK is the card\'s Stop again');
});
