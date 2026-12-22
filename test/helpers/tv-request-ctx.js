'use strict';
// Names the renderer declares beside its open/stop/end functions, for tests that run a slice of it in a VM. The real
// tv-request.js, with nothing listening: these tests are about something else. A test's own values win.
const SpritzTvRequest = require('../../src/renderer/tv-request');
module.exports = (ctx) => {
  const defaults = { SpritzTvRequest, tvRequest: SpritzTvRequest.create(() => {}), filmOpening: false,
    castWatchdog: null, handBackNote: null, // no other screen is awaited (one-screen-at-a-time.test.js)
    paintNext() {}, refreshNext() {}, tellTvNext() {} }; // the Next episode button (next-button-mac.test.js)
  for (const k of Object.keys(defaults)) if (!(k in ctx)) ctx[k] = defaults[k];
  return ctx;
};
