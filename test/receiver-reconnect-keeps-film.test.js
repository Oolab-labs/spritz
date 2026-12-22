'use strict';

// Edge-case hunt 2026-12-22, bug 1, seen on the LG: a TV that dropped off the network mid-film and came straight
// back was listed for a moment as online and idle, before its greeting (which says what it holds) had been read.
// The Mac took that as "the TV let go of the film", handed it back, and the TV played on with nobody in control.
//
// The real service on a real socket, feeding the real syncReceiverPlayback out of renderer.js.

const os = require('os');
const fs = require('fs');
const path = require('path');
process.env.TMPDIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-rkf-'));

const { test } = require('node:test');
const assert = require('assert');
const http = require('http');
const net = require('net');
const vm = require('vm');
const crypto = require('crypto');
const wsf = require('../src/main/ws-frame');
const proto = require('../src/main/receiver-protocol');
const R = require('../src/main/receiver-registry');
const store = require('../src/main/receiver-store');
const createReceiverService = require('../src/main/receiver-service');

const FILM = { mediaId: 'm1', epoch: 'e1' };
const until = async (what, fn) => {
  for (let i = 0; i < 300; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 10)); }
  throw new Error('timed out waiting for ' + what);
};

// A TV: connects, greets with what it holds, proves itself, and records what the Mac sends.
function tv(port, token, playing) {
  return new Promise((resolve, reject) => {
    const msgs = [];
    const socket = net.connect(port, '127.0.0.1', () => socket.write(['GET /receiver HTTP/1.1', 'Host: 127.0.0.1', 'Upgrade: websocket',
      'Connection: Upgrade', 'Sec-WebSocket-Key: ' + crypto.randomBytes(16).toString('base64'), 'Sec-WebSocket-Version: 13', '', ''].join('\r\n')));
    const send = (m) => {
      const body = Buffer.from(proto.serialize(m)), mask = crypto.randomBytes(4), masked = Buffer.from(body.map((b, i) => b ^ mask[i & 3]));
      const h = body.length < 126 ? Buffer.from([0x81, 0x80 | body.length]) : Buffer.from([0x81, 0xfe, body.length >> 8, body.length & 255]);
      socket.write(Buffer.concat([h, mask, masked]));
    };
    let up = false, buf = Buffer.alloc(0), st = null, sid = null;
    const c = { msgs, drop: () => socket.destroy(), report: (kind, body) => send(proto[kind](sid, body)) };
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!up) { const i = buf.indexOf('\r\n\r\n'); if (i < 0) return; up = true; buf = buf.subarray(i + 4); }
      const out = wsf.decode(buf, st); buf = out.rest; st = out.state || st;
      for (const f of out.frames) {
        const r = f.type === 'text' ? proto.parse(f.text) : { ok: false };
        if (!r.ok) continue;
        msgs.push(r.msg);
        if (r.msg.type === 'hello') {
          sid = r.msg.sid;
          send({ ...proto.helloFrom(sid, { receiverId: 'lg-1', name: 'LG', platform: 'webos', version: '0.6.2' }), playing });
          send(proto.auth(sid, { receiverId: 'lg-1', proof: R.proofFor(token, r.msg.nonce) }));
        }
        if (r.msg.type === 'auth.ok') resolve(c);
      }
    });
    socket.on('error', reject);
  });
}

// The renderer's own decision, run on every device list the service sends it.
function renderer() {
  const src = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
  const a = src.indexOf('function syncReceiverPlayback('), b = src.indexOf('\n}\n', a);
  assert.ok(a >= 0 && b > a);
  const ctx = {
    engine: 'receiver', sourceIntent: 1, activeReceiver: { id: 'lg-1', source: 1, mediaId: 'm1' }, receiverTargets: [],
    seek: {}, st: {}, released: 0, showIcon() {}, updateRemoteTime() {}, castReached() {}, receiverFinished() {}
  };
  ctx.releaseFromReceiver = () => { ctx.released++; ctx.activeReceiver = null; };
  vm.createContext(ctx); vm.runInContext(src.slice(a, b + 2), ctx);
  return { ctx, sync(list) { ctx.receiverTargets = list; ctx.syncReceiverPlayback(); } };
}

async function withMac(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'svc-')), file = path.join(dir, 'receivers.json');
  const reg = R.emptyRegistry();
  const { code } = R.beginPairing(reg, { sessionId: 'seed', receiverId: 'lg-1', name: 'LG', platform: 'webos' });
  const { token } = R.confirmPairing(reg, { code });
  store.save(file, reg);
  const server = http.createServer((req, res) => res.end());
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const svc = createReceiverService({ storePath: file, lan: { onServer(f) { f(server); return () => {}; } }, onLog() {}, beaconPort: 0 });
  svc.start();
  const lists = [], mac = renderer();
  svc.on('targets', (list) => { lists.push(list[0]); mac.sync(list); });
  const open = [];
  const connect = async (playing) => { const c = await tv(server.address().port, token, playing); open.push(c); return c; };
  // Cast the film and have the TV play it, so the Mac has seen the TV holding it.
  const casting = async () => {
    const c = await connect(null);
    svc.play('lg-1', { ...FILM, url: 'http://mac/a.m3u8' });
    await until('the load', () => c.msgs.some((m) => m.type === 'load'));
    c.report('loaded', { ...FILM, durationSec: 5000 });
    c.report('state', { ...FILM, state: 'playing' });
    await until('the film playing', () => mac.ctx.activeReceiver && mac.ctx.activeReceiver.confirmed);
    c.drop();
    await until('the drop', () => svc.targets()[0].status === 'offline');
    lists.length = 0;
  };
  try { await fn({ svc, lists, mac, connect, casting }); } finally {
    open.forEach((c) => c.drop()); svc.stop();
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const saidEmpty = (lists) => lists.filter((t) => t.playback && t.playback.mediaId === null);

test('a TV that drops and returns still playing the film stays under the Mac\'s control', async () => {
  await withMac(async ({ svc, lists, mac, connect, casting }) => {
    await casting();
    await connect({ ...FILM, currentTime: 120, state: 'playing' });
    await until('the film to be listed', () => (svc.targets()[0].playback || {}).mediaId === 'm1');
    assert.equal(mac.ctx.released, 0, 'the Mac let go of a film the TV was still playing');
    assert.deepEqual(saidEmpty(lists), [], 'the TV was listed as holding nothing before it had said what it holds');
    assert.equal(mac.ctx.st.currentTime, 120, 'the Mac is following the TV again');
  });
});

test('a TV that returns without the film is sent it again, and the Mac keeps control while it loads', async () => {
  await withMac(async ({ svc, lists, mac, connect, casting }) => {
    await casting();
    const c = await connect(null);
    await until('the reload', () => c.msgs.some((m) => m.type === 'load'));
    assert.equal(mac.ctx.released, 0, 'the Mac let go of the film it was sending to the TV');
    assert.deepEqual(saidEmpty(lists), []);
    const p = svc.targets()[0].playback;
    assert.equal(p.mediaId, 'm1'); assert.equal(p.epoch, 'e1'); assert.equal(p.state, 'loading');
  });
});

test('a TV that lets go of the film after returning still hands it back', async () => {
  await withMac(async ({ mac, connect, casting }) => {
    await casting();
    const c = await connect({ ...FILM, currentTime: 120, state: 'playing' });
    c.report('state', { mediaId: null, state: 'idle' });
    await until('the hand-back', () => mac.ctx.released === 1);
  });
});

test('a TV that connects with nothing to play is listed as idle once it has said so', async () => {
  await withMac(async ({ lists, connect }) => {
    await connect(null);
    await until('an idle listing', () => lists.some((t) => t.playback && t.playback.state === 'idle'));
    assert.equal(lists[lists.length - 1].playback.mediaId, null);
  });
});
