'use strict';

// rc.19 stability hunt 4 (found by reading, not yet seen on hardware): lanserver names its own host in
// every media URL once, when the URL is built (lanAddress()). The receiver service stored that string
// and sent it verbatim, on the first LOAD and again on every reconnect LOAD. After the Mac's address
// changed mid-film (Ethernet unplugged with Wi-Fi still up, a new DHCP lease after sleep), the TV found
// the Mac again at its new address and was then sent a LOAD naming the old one: a dead host, a frozen
// or failed load, and nothing on the Mac rebuilt the URL. On a Mac with two interfaces the TV could be
// handed the address it did not use to reach the Mac from the very first load.
//
// The control socket already proves which of the Mac's addresses this television can reach: the
// address it connected to. These tests pin that a media URL served by the same server is sent naming
// that address, whatever address it was built with.

const os = require('os');
const fs = require('fs');
const path = require('path');
process.env.TMPDIR = process.env.TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-urlhost-root-'));

const { test } = require('node:test');
const assert = require('assert');
const http = require('http');
const net = require('net');
const crypto = require('crypto');
const wsf = require('../src/main/ws-frame');
const proto = require('../src/main/receiver-protocol');
const R = require('../src/main/receiver-registry');
const store = require('../src/main/receiver-store');
const createReceiverService = require('../src/main/receiver-service');

// 192.0.2.0/24 is TEST-NET-1: an address that is never this machine, standing in for the Mac's
// previous address after it changed.
const OLD = '192.0.2.10';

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
      next(type, ms) {
        const i = msgs.findIndex((m) => m.type === type);
        if (i >= 0) return Promise.resolve(msgs.splice(i, 1)[0]);
        return new Promise((res, rej) => {
          const timer = setTimeout(() => rej(new Error('timed out waiting for ' + type)), ms || 3000);
          waiters.push({ type, res, timer });
        });
      },
      quiet(type, ms) { return new Promise((res) => setTimeout(() => res(!msgs.some((m) => m.type === type)), ms || 350)); },
      close() { try { socket.destroy(); } catch (e) {} }
    };
    socket.on('data', (chunk) => {
      if (!up) {
        head = Buffer.concat([head, chunk]);
        const i = head.indexOf('\r\n\r\n');
        if (i < 0) return;
        if (!/101 Switching/.test(head.slice(0, i).toString())) return reject(new Error('no upgrade'));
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

async function withService(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-urlhost-'));
  const reg = R.emptyRegistry();
  const b = R.beginPairing(reg, { sessionId: 'seed', receiverId: 'lg-1', name: 'Living Room LG', platform: 'webos' });
  const token = R.confirmPairing(reg, { code: b.code }).token;
  const file = path.join(dir, 'receivers.json');
  store.save(file, reg);
  const server = http.createServer((req, res) => { res.writeHead(404); res.end(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const svc = createReceiverService({ storePath: file, lan: fakeLan(server), onLog: () => {}, beaconPort: 0 });
  svc.start();
  try { await fn({ svc, port: server.address().port, token }); }
  finally {
    svc.stop();
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function authed(port, token, playing) {
  const c = await client(port);
  const hello = await c.next('hello');
  c.send(Object.assign(proto.helloFrom(hello.sid, { receiverId: 'lg-1', name: 'Living Room LG', platform: 'webos', version: '0.6.0' }), { playing }));
  c.send(proto.auth(hello.sid, { receiverId: 'lg-1', proof: R.proofFor(token, hello.nonce) }));
  await c.next('auth.ok');
  return c;
}

const host = (u) => new URL(u).host;

test('the first LOAD names the address the television reached, not the one the URL was built with', async () => {
  await withService(async ({ svc, port, token }) => {
    const c = await authed(port, token, null);
    svc.play('lg-1', { mediaId: 'm1', url: `http://${OLD}:${port}/hls/tok/index.m3u8`, startSec: 12,
      subtitles: [{ id: 'source-subtitle-0', url: `http://${OLD}:${port}/hls/tok/sub_0.vtt`, lang: 'en', name: 'English' }] });
    const load = await c.next('load');
    assert.equal(host(load.url), `127.0.0.1:${port}`, 'the LOAD names a host the television did not reach');
    assert.equal(new URL(load.url).pathname, '/hls/tok/index.m3u8');
    assert.equal(new URL(load.url).searchParams.get('spritzStart'), '12', 'the start hint was lost');
    assert.equal(host(load.subtitles[0].url), `127.0.0.1:${port}`, 'a subtitle URL names a host the television did not reach');
    c.close();
  });
});

// The reported failure: the Mac's address changed, the TV reconnected at the new one holding nothing
// playable, and was re-sent the stored URL naming the old address.
test('a reconnect LOAD after the Mac\'s address changed names the address the television reached', async () => {
  await withService(async ({ svc, port, token }) => {
    const first = await authed(port, token, null);
    svc.play('lg-1', { mediaId: 'm1', url: `http://${OLD}:${port}/file/tok/film.mp4` });
    await first.next('load');
    first.close();
    const again = await authed(port, token, null);
    const load = await again.next('load');
    assert.equal(load.mediaId, 'm1');
    assert.equal(load.url, `http://127.0.0.1:${port}/file/tok/film.mp4`, 'the reconnect re-sent the dead host');
    again.close();
  });
});

test('late subtitles, and their re-send on an adopting reconnect, name the address the television reached', async () => {
  await withService(async ({ svc, port, token }) => {
    const subs = [{ id: 'source-subtitle-0', url: `http://${OLD}:${port}/rsub/tok/0.vtt`, lang: 'en', name: 'English' }];
    const first = await authed(port, token, null);
    svc.play('lg-1', { mediaId: 'm1', url: `http://${OLD}:${port}/file/tok/film.mp4` });
    await first.next('load');
    svc.addSubtitles('lg-1', { mediaId: 'm1', subtitles: subs });
    assert.equal(host((await first.next('subtitles')).subtitles[0].url), `127.0.0.1:${port}`);
    first.close();
    const again = await authed(port, token, { mediaId: 'm1', currentTime: 2511, state: 'playing' });
    assert.equal(host((await again.next('subtitles')).subtitles[0].url), `127.0.0.1:${port}`);
    assert.equal(await again.quiet('load'), true, 'the adopting reconnect restarted the film');
    again.close();
  });
});

// Only URLs this server made are its to re-address. Another machine's address on another port is
// someone else's media and must reach the television untouched.
test('a URL on another server is sent exactly as given', async () => {
  await withService(async ({ svc, port, token }) => {
    const c = await authed(port, token, null);
    const other = port === 8000 ? 8001 : 8000;
    svc.play('lg-1', { mediaId: 'm1', url: `http://192.0.2.20:${other}/movies/film.mp4` });
    assert.equal((await c.next('load')).url, `http://192.0.2.20:${other}/movies/film.mp4`);
    c.close();
  });
});
