'use strict';
// Subtitles > Search online: after the XML-RPC search, main.js downloads the .gz with fetchGz. That request had
// no timeout and the response had no 'error' listener (unlike xmlrpc, which times out at 15 s). A download host
// that accepts the connection and then stalls (captive portal, VPN switch) left the promise pending forever, so
// the subtitle:online invoke never answered and the renderer showed neither a subtitle nor an error. A reset
// mid-body emitted 'error' on the response with no listener, which went to the global uncaughtException logger
// and still left the promise pending. fetchGz must settle in both cases.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { EventEmitter } = require('events');
const source = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function harness() {
  const reqs = [];
  const https = {
    get(u, opts, cb) {
      const req = new EventEmitter();
      req.timeouts = [];
      req.setTimeout = (ms, fn) => { req.timeouts.push({ ms, fn }); return req; };
      req.destroy = (err) => { req.destroyed = true; if (err) process.nextTick(() => req.emit('error', err)); return req; };
      req.respond = (res) => cb(res);
      reqs.push(req);
      return req;
    }
  };
  const ctx = { https, Buffer };
  vm.createContext(ctx);
  vm.runInContext(slice('const fetchGz = (u) =>', '\n      // OpenSubtitles will transcode').replace('const fetchGz', 'globalThis.fetchGz'), ctx);
  return { ctx, reqs };
}
// Resolves to 'pending' if p has not settled within a few ticks.
const state = (p) => Promise.race([p.then(() => 'resolved', (e) => 'rejected: ' + e.message), new Promise((r) => setTimeout(() => r('pending'), 20))]);

test('a download host that stalls times the request out instead of hanging forever', async () => {
  const h = harness();
  const p = h.ctx.fetchGz('https://dl.opensubtitles.org/en/download/file/1');
  const req = h.reqs[0];
  assert.equal(req.timeouts.length, 1, 'the download request has a timeout');
  assert.ok(req.timeouts[0].ms > 0 && req.timeouts[0].ms <= 30000, 'timeout is bounded');
  req.timeouts[0].fn();
  assert.equal(req.destroyed, true, 'the stalled request is destroyed, not leaked');
  assert.match(await state(p), /^rejected: timeout/);
});

test('a connection reset mid-body rejects the download', async () => {
  const h = harness();
  const p = h.ctx.fetchGz('https://dl.opensubtitles.org/en/download/file/1');
  const res = new EventEmitter(); res.statusCode = 200; res.resume = () => {}; res.destroy = () => {};
  h.reqs[0].respond(res);
  res.emit('data', Buffer.from('partial'));
  // With no 'error' listener EventEmitter throws here, which in the app lands in the uncaughtException logger.
  assert.doesNotThrow(() => res.emit('error', Object.assign(new Error('aborted'), { code: 'ECONNRESET' })));
  assert.match(await state(p), /^rejected: aborted/);
});

test('a complete download still resolves with the body', async () => {
  const h = harness();
  const p = h.ctx.fetchGz('https://dl.opensubtitles.org/en/download/file/1');
  const res = new EventEmitter(); res.statusCode = 200;
  h.reqs[0].respond(res);
  res.emit('data', Buffer.from('ab')); res.emit('data', Buffer.from('cd')); res.emit('end');
  assert.equal((await p).toString(), 'abcd');
});
