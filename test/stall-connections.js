'use strict';
// Preload (node --require) that makes this process behave like a busy CI runner, deterministically:
// every HTTP server in the process takes up a new connection STALL_MS late, so every request is
// answered late. A test whose outcome depends on a short real-time budget (a 50 ms SOAP poll, a
// 100 ms proxy header deadline) loses that race here every time instead of once in a few hundred CI
// runs. Used by test/ci-flaky-timing.test.js; not a test file itself (no .test.js suffix).
const http = require('http');
const net = require('net');
const STALL_MS = Number(process.env.SPRITZ_TEST_STALL_MS) || 300;
// Captured now: a test that mocks timers replaces the global later, and this delay must stay real.
const realSetTimeout = setTimeout;
const emit = net.Server.prototype.emit;
net.Server.prototype.emit = function (ev, ...args) {
  if (ev === 'connection' && this instanceof http.Server) {
    realSetTimeout(() => emit.call(this, ev, ...args), STALL_MS);
    return true;
  }
  return emit.call(this, ev, ...args);
};
