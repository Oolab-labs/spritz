'use strict';
/* The Magic Remote's gyro pointer sends mousemove at display rate while it moves. Each event used to
 * run showUi() -> paint(): ~10 DOM writes including an innerHTML re-parse of the play/pause SVG, so the
 * TV's main thread was busy for as long as the pointer moved (rc19 stability hunt 3). */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

function fixture() {
  const glyphWrites = [], uiPaints = [], listeners = {}, nodes = {};
  const el = id => {
    if (!nodes[id]) {
      const n = { style: {}, hidden: false, textContent: '', className: '' };
      if (id === 'play-pause') Object.defineProperty(n, 'innerHTML', { set: v => glyphWrites.push(v), get: () => glyphWrites[glyphWrites.length - 1] });
      if (id === 'ui') Object.defineProperty(n, 'className', { set: v => uiPaints.push(v), get: () => uiPaints[uiPaints.length - 1] });
      nodes[id] = n;
    }
    return nodes[id];
  };
  const video = { paused: false, ended: false, currentTime: 10 };
  const ctx = {
    el, video, noteRemoteActivity() {}, paintNote() {}, note() {}, media: { id: 'film', ranOut: false }, pendingMetadataLoad: false, trackMenu: null, controlIds: [],
    filmDuration: () => 100, filmTime: t => t, hhmmss: String, bufferedUntil: () => 20,
    relativeSeekBase: () => 0, seekTo() {}, togglePlayback() {}, openTrackMenu() {}, stop() {}, macLinked: true,
    uiTimer: null, setTimeout: () => 1, clearTimeout() {},
    document: { activeElement: null, addEventListener: (name, fn) => { listeners[name] = fn; } },
  };
  const begin = source.indexOf('var GLYPH_PLAY');
  vm.runInNewContext(source.slice(begin, source.indexOf("el('play-pause').onclick", begin)), ctx);
  return { ctx, glyphWrites, uiPaints, listeners, video };
}

test('a burst of Magic Remote mousemoves paints the overlay once, not once per event', () => {
  const f = fixture();
  for (let i = 0; i < 30; i++) f.listeners.mousemove();
  assert.equal(f.ctx.uiShown, true);
  assert.equal(f.ctx.pointerMode, true);
  assert.equal(f.uiPaints.length, 1, 'overlay repainted ' + f.uiPaints.length + ' times for one pointer sweep');
});

test('the pointer still brings the overlay back after it hid', () => {
  const f = fixture();
  f.listeners.mousemove();
  f.ctx.hideUi();
  assert.equal(f.ctx.uiShown, false);
  f.listeners.mousemove();
  assert.equal(f.ctx.uiShown, true);
  assert.equal(f.ctx.pointerMode, true);
});

test('paint() rewrites the play/pause glyph only when it changes', () => {
  const f = fixture();
  f.ctx.paint(); f.ctx.paint(); f.ctx.paint();
  assert.equal(f.glyphWrites.length, 1, 'unchanged glyph re-parsed on every paint');
  assert.equal(f.glyphWrites[0], f.ctx.GLYPH_PAUSE);
  f.video.paused = true; f.ctx.paint();
  assert.deepEqual(f.glyphWrites.slice(1), [f.ctx.GLYPH_PLAY]);
});
