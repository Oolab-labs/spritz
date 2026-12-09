'use strict';
// Subtitles > Search online: xmlrpc() (LogIn + SearchSubtitles against api.opensubtitles.org) listened only for
// 'data' and 'end' on the response. When the server sends headers and then closes the connection before the body
// ends, Node destroys the response with an 'aborted' error, emits that error only if someone listens for it, and
// never emits 'end'. The socket is gone, so the request's 15 s timeout never fires either. The subtitle:online
// invoke stayed pending forever and the renderer sat on 'Searching OpenSubtitles…'. fetchGz (the download) was
// given a response 'error' listener in PR #136; the search must settle the same way.
// These tests run the real function against a real local HTTP server so Node's own close handling is exercised.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm'), http = require('http');
const source = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

// A server that sends 200 + headers promising a longer body, writes part of it, then closes cleanly (FIN).
function cutServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'text/xml', 'Content-Length': '1000' });
        res.write('<?xml version="1.0"?><methodResponse>', () => setTimeout(() => res.socket.end(), 10));
      });
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}
function load(port) {
  // https.request/get are pointed at the local plain-HTTP server; everything else is the real Node client.
  const https = {
    request: (opts, cb) => http.request({ ...opts, host: '127.0.0.1', port }, cb),
    get: (u, opts, cb) => http.get('http://127.0.0.1:' + port + '/', opts, cb)
  };
  const ctx = { https, Buffer, console };
  vm.createContext(ctx);
  vm.runInContext(slice('function xmlrpc(method, body)', '\n  const xmlStr').replace('function xmlrpc', 'globalThis.xmlrpc = function xmlrpc'), ctx);
  vm.runInContext(slice('const fetchGz = (u) =>', '\n      // OpenSubtitles will transcode').replace('const fetchGz', 'globalThis.fetchGz'), ctx);
  return ctx;
}
const state = (p) => Promise.race([p.then(() => 'resolved', (e) => 'rejected: ' + e.message), new Promise((r) => setTimeout(() => r('pending'), 500))]);

test('a search response cut short by a clean close rejects instead of hanging forever', async () => {
  const srv = await cutServer();
  try {
    const ctx = load(srv.address().port);
    assert.match(await state(ctx.xmlrpc('SearchSubtitles', '')), /^rejected: /);
  } finally { srv.close(); srv.closeAllConnections(); }
});

test('the download (fetchGz) settles on the same early close', async () => {
  const srv = await cutServer();
  try {
    const ctx = load(srv.address().port);
    assert.match(await state(ctx.fetchGz('https://dl.opensubtitles.org/x')), /^rejected: /);
  } finally { srv.close(); srv.closeAllConnections(); }
});

test('a complete search response still resolves with the body', async () => {
  const srv = http.createServer((req, res) => { req.resume(); req.on('end', () => res.end('<methodResponse>ok</methodResponse>')); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const ctx = load(srv.address().port);
    assert.equal(await ctx.xmlrpc('LogIn', ''), '<methodResponse>ok</methodResponse>');
  } finally { srv.close(); }
});
