'use strict';
// A deferred VOD serve (ensureSegment / ensureSub callback) can reach pipeFile after the receiver
// has already aborted the request. 'close' has fired by then, so pipeFile's close listener never
// runs, a destroyed ServerResponse emits no 'error', and pipe() pauses the reader forever — one
// leaked fd per abort. Drive it through a real http server so the response is a genuine one.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), http = require('http');
const source = fs.readFileSync(path.join(__dirname, '../src/main/lanserver.js'), 'utf8');
const ctx = {}; vm.createContext(ctx);
vm.runInContext(source.slice(source.indexOf('function pipeFile('), source.indexOf('const REMUX_DIR')), ctx);

test('a reader piped into an already-closed response is destroyed, not left paused with its fd open', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-pipe-')), 'seg.ts');
  fs.writeFileSync(file, Buffer.alloc(4 * 1024 * 1024, 7)); // bigger than one socket write, so pipe must pause
  let reader, client;
  const served = new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      // The client hangs up only once the request is here. A fixed delay raced the server on a slow CI runner: a
      // client gone before the request arrived means no response, no 'close', and a test that waits forever.
      setImmediate(() => client.destroy());
      res.on('close', () => {
        // The deferred callback fires only after the client has gone, exactly as ensureSegment does.
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'video/mp2t' });
          reader = fs.createReadStream(file);
          ctx.pipeFile(res, reader);
          setTimeout(() => { server.close(); resolve(); }, 200);
        }, 20);
      });
    });
    server.listen(0, '127.0.0.1', () => {
      client = http.get({ port: server.address().port, host: '127.0.0.1', path: '/vod/x/seg0.ts' });
      client.on('error', () => {});
    });
  });
  await served;
  assert.equal(reader.destroyed, true, 'reader still open: its fd leaks for the life of the process');
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
});
