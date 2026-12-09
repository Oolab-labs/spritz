'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const createLan = require('../src/main/lanserver');

// The proxy's header deadline runs on a mocked clock: it fires when a test ticks it and never
// otherwise. On a real clock the 100 ms cases raced the machine — on a loaded macOS CI runner the
// deadline fired before the upstream had even received the request, the proxy destroyed it,
// `arrival` never resolved and the file died on the 60 s test timeout; the 2 s cases are the same
// race, only rarer. Enabled after serveDlna has issued its URL, so only the proxy's own timer (armed
// when a request comes in) is on the mocked clock, not the server's startup.
async function fixture(t, fn, timeout = 2000) {
  const sockets = new Set();
  let arrived;
  const arrival = new Promise((resolve) => { arrived = resolve; });
  const upstream = http.createServer((req, res) => arrived({ req, res }));
  upstream.on('connection', (socket) => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const lan = createLan({ proxyHeaderTimeoutMs: timeout });
  try {
    const issued = await new Promise((resolve) => lan.serveDlna(`http://127.0.0.1:${upstream.address().port}/media`, 'video/mp4', resolve));
    if (!issued) return t.skip('no LAN address');
    const url = new URL(issued); url.hostname = '127.0.0.1';
    t.mock.timers.enable({ apis: ['setTimeout'] });
    await fn({ url, lan, arrival });
  } finally {
    lan.teardown();
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => upstream.close(resolve));
  }
}

for (const method of ['GET', 'HEAD']) {
  test(`${method} pre-header request is retired on cancellation`, async (t) => {
    await fixture(t, async ({ url, lan, arrival }) => {
      const request = http.request(url, { method });
      const downstreamClosed = new Promise((resolve) => request.once('error', resolve));
      request.end();
      const { res } = await arrival;
      const upstreamClosed = new Promise((resolve) => res.once('close', resolve));
      lan.cancelActive();
      await Promise.all([downstreamClosed, upstreamClosed]);
      assert.ok(res.destroyed);
    });
  });
  test(`${method} teardown drains pending upstream requests`, async (t) => {
    await fixture(t, async ({ url, lan, arrival }) => {
      const request = http.request(url, { method });
      const ended = new Promise((resolve) => request.once('error', resolve));
      request.end();
      const { res } = await arrival;
      const closed = new Promise((resolve) => res.once('close', resolve));
      lan.teardown();
      await Promise.all([ended, closed]);
      assert.ok(res.destroyed);
    });
  });
  test(`${method} downstream disconnect releases a pre-header reader`, async (t) => {
    await fixture(t, async ({ url, arrival }) => {
      const request = http.request(url, { method });
      request.on('error', () => {}); request.end();
      const { res } = await arrival;
      const closed = new Promise((resolve) => res.once('close', resolve));
      request.destroy();
      await closed;
      assert.ok(res.destroyed);
    });
  });
}

test('header deadline retires the upstream and answers 504', async (t) => {
  await fixture(t, async ({ url, arrival }) => {
    const response = new Promise((resolve, reject) => {
      http.get(url, (res) => { res.resume(); res.once('end', () => resolve(res.statusCode)); }).on('error', reject);
    });
    const { res } = await arrival;
    const closed = new Promise((resolve) => res.once('close', resolve));
    t.mock.timers.tick(100);
    assert.equal(await response, 504);
    await closed;
  }, 100);
});

test('slow valid bodies survive the header deadline but cancel drains them', async (t) => {
  await fixture(t, async ({ url, lan, arrival }) => {
    let response;
    const opened = new Promise((resolve, reject) => {
      http.get(url, (res) => { response = res; res.on('error', () => {}); res.once('data', () => resolve()); res.resume(); }).on('error', reject);
    });
    const { res } = await arrival;
    res.writeHead(200, { 'Content-Length': 100 }); res.write('a');
    await opened;
    t.mock.timers.tick(150); // well past the deadline: headers arrived, so it must not fire
    // Proof of life rather than a fixed wait: a further chunk reaches the client only if the deadline
    // left the stream alone; had it fired, the client sees 'close' instead.
    const alive = await new Promise((resolve) => {
      response.once('data', () => resolve(true)); response.once('close', () => resolve(false)); res.write('b');
    });
    assert.equal(alive, true);
    assert.equal(response.destroyed, false);
    const closed = new Promise((resolve) => res.once('close', resolve));
    lan.cancelActive(); await closed;
    assert.ok(res.destroyed);
  }, 100);
});
