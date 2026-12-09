'use strict';
// The vm harnesses run slices of renderer.js. The Direction B cast icons added a few globals those slices now call
// (the icon set, the toolbar error flash, the overlay state, the Stop control). A harness that does not test them
// gets the real icon set and no-op stand-ins; anything the harness already defines is left alone.
const SpritzCastIcons = require('../../src/renderer/cast-icons');
module.exports = function withCastIcons(ctx) {
  const defaults = { SpritzCastIcons, flashCastError() {}, setStopControl() {}, setCastOverlayState() {}, refreshCast() {}, paintCastButton() {} };
  for (const [k, v] of Object.entries(defaults)) if (!(k in ctx)) ctx[k] = v;
  return ctx;
};
