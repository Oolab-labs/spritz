'use strict';

// A television that starts pairing and then goes away (app quit, TV switched off, socket dropped)
// takes its pairing code with it: the hub cancels the code when the socket dies. The Mac's pairing
// prompt must go with it. It did not: the service's 'disconnected' handler emitted only 'targets',
// and the renderer replaces its pending-pairing list only on a 'pairing' event, so the prompt
// "<TV> is showing a pairing code" and the Cast button stayed up, and typing the code the TV had
// shown failed with "no pending pairing matches that code".

const os = require('os');
const fs = require('fs');
const path = require('path');
process.env.TMPDIR = process.env.TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-svcroot-'));

const { test } = require('node:test');
const assert = require('assert');
const http = require('http');
const net = require('net');
const crypto = require('crypto');
const wsf = require('../src/main/ws-frame');
const proto = require('../src/main/receiver-protocol');
const createReceiverService = require('../src/main/receiver-service');

function fakeLan(server) {
  return { onServer(fn) { fn(server); return () => {}; } };
}

function client(port) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => {
      socket.write(['GET /receiver HTTP/1.1', 'Host: 127.0.0.1', 'Upgrade: websocket', 'Connection: Upgrade',
        'Sec-WebSocket-Key: ' + crypto.randomBytes(16).toString('base64'), 'Sec-WebSocket-Version: 13', '', ''].join('\r\n'));
    });
    let head = Buffer.alloc(0), up = false, buf = Buffer.alloc(0), st = null;
    const msgs = [], waiters = [];
    const c = {
      send(m) {
        const body = Buffer.from(proto.serialize(m), 'utf8');
        const mask = crypto.randomBytes(4);
        const masked = Buffer.from(body);
        for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i & 3];
        let h;
        if (body.length < 126) { h = Buffer.alloc(2); h[1] = 0x80 | body.length; }
        else { h = Buffer.alloc(4); h[1] = 0x80 | 126; h.writeUInt16BE(body.length, 2); }
        h[0] = 0x81;
        socket.write(Buffer.concat([h, mask, masked]));
      },
      next(type) {
        const i = msgs.findIndex((m) => m.type === type);
        if (i >= 0) return Promise.resolve(msgs.splice(i, 1)[0]);
        return new Promise((res, rej) => {
          const timer = setTimeout(() => rej(new Error('timed out waiting for ' + type)), 3000);
          waiters.push({ type, res, timer });
        });
      },
      close() { try { socket.destroy(); } catch (e) {} }
    };
    socket.on('data', (chunk) => {
      if (!up) {
        head = Buffer.concat([head, chunk]);
        const i = head.indexOf('\r\n\r\n');
        if (i < 0) return;
        up = true; buf = head.slice(i + 4); resolve(c);
      } else buf = Buffer.concat([buf, chunk]);
      const out = wsf.decode(buf, st);
      buf = out.rest; st = out.state || st;
      for (const f of out.frames) {
        if (f.type !== 'text') continue;
        const r = proto.parse(f.text);
        if (!r.ok) continue;
        const w = waiters.findIndex((x) => x.type === r.msg.type);
        if (w >= 0) { const it = waiters.splice(w, 1)[0]; clearTimeout(it.timer); it.res(r.msg); }
        else msgs.push(r.msg);
      }
    });
    socket.on('error', reject);
  });
}

test('a television that leaves mid-pairing clears the Mac\'s pairing prompt', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-svc-'));
  const server = http.createServer((req, res) => { res.writeHead(404); res.end(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const svc = createReceiverService({ storePath: path.join(dir, 'r.json'), lan: fakeLan(server), beaconPort: 0 });
  const pairingEvents = [];
  svc.on('pairing', (p) => pairingEvents.push(p));
  svc.start();
  try {
    const c = await client(server.address().port);
    const hello = await c.next('hello');
    c.send(proto.helloFrom(hello.sid, { receiverId: 'lg-new', name: 'Living Room LG', platform: 'webos' }));
    c.send(proto.envelope('pair.request', hello.sid, {}));
    await c.next('pair.challenge');
    assert.equal(pairingEvents.length, 1, 'the prompt was never raised');
    assert.equal(pairingEvents[0].length, 1);

    const gone = new Promise((res) => svc.once('targets', res));
    c.close();
    await gone;

    assert.ok(pairingEvents.length >= 2, 'no pairing event after the television left — the Mac keeps showing the prompt');
    assert.deepEqual(pairingEvents[pairingEvents.length - 1], [], 'the last pairing event still lists the gone television');
  } finally {
    svc.stop();
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
