'use strict';
// The real receiver service on a real socket, feeding the real syncReceiverPlayback out of renderer.js, with a
// scripted TV on the other end. `casting()` leaves a film cast, seen playing, and the connection dropped.

const os = require('os');
const fs = require('fs');
const path = require('path');
process.env.TMPDIR = process.env.TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-rkf-'));

const assert = require('assert');
const http = require('http');
const net = require('net');
const vm = require('vm');
const crypto = require('crypto');
const wsf = require('../../src/main/ws-frame');
const proto = require('../../src/main/receiver-protocol');
const R = require('../../src/main/receiver-registry');
const store = require('../../src/main/receiver-store');
const createReceiverService = require('../../src/main/receiver-service');

const FILM = { mediaId: 'm1', epoch: 'e1' };
const until = async (what, fn) => {
  for (let i = 0; i < 300; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 10)); }
  throw new Error('timed out waiting for ' + what);
};

// A TV: connects, greets with what it holds, proves itself, and records what the Mac sends.
function tv(port, token, greeting) {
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
    // hangUp(code): a clean close, as a web page's socket.close(code) makes one (a masked close frame, then the end).
    const hangUp = (code) => {
      const body = code ? Buffer.from([code >> 8, code & 255]) : Buffer.alloc(0), mask = crypto.randomBytes(4);
      socket.write(Buffer.concat([Buffer.from([0x88, 0x80 | body.length]), mask, Buffer.from(body.map((b, i) => b ^ mask[i & 3]))]));
    };
    let pings = 0; // the Mac's pings, which this TV never answers
    const c = { msgs, drop: () => socket.destroy(), hangUp, report: (kind, body) => send(proto[kind](sid, body)), pings: () => pings };
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!up) { const i = buf.indexOf('\r\n\r\n'); if (i < 0) return; up = true; buf = buf.subarray(i + 4); }
      const out = wsf.decode(buf, st); buf = out.rest; st = out.state || st;
      for (const f of out.frames) {
        if (f.type === 'ping') pings++;
        const r = f.type === 'text' ? proto.parse(f.text) : { ok: false };
        if (!r.ok) continue;
        msgs.push(r.msg);
        if (r.msg.type === 'hello') {
          sid = r.msg.sid;
          send({ ...proto.helloFrom(sid, { receiverId: 'lg-1', name: 'LG', platform: 'webos', version: '0.6.2' }), ...greeting });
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
  const src = fs.readFileSync(path.join(__dirname, '../../src/renderer/renderer.js'), 'utf8');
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

// `opts`: more options for the service (what main.js gives it).
async function withMac(fn, opts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'svc-')), file = path.join(dir, 'receivers.json');
  const reg = R.emptyRegistry();
  const { code } = R.beginPairing(reg, { sessionId: 'seed', receiverId: 'lg-1', name: 'LG', platform: 'webos' });
  const { token } = R.confirmPairing(reg, { code });
  store.save(file, reg);
  const server = http.createServer((req, res) => res.end());
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const svc = createReceiverService({ storePath: file, lan: { onServer(f) { f(server); return () => {}; } }, onLog() {}, beaconPort: 0, ...opts });
  svc.start();
  const lists = [], stopped = [], mac = renderer();
  svc.on('playback-stopped', (e) => stopped.push(e));
  svc.on('targets', (list) => { lists.push(list[0]); mac.sync(list); });
  const open = [];
  // `also`: whatever else the TV says in its greeting.
  const connect = async (playing, also) => { const c = await tv(server.address().port, token, { playing, ...also }); open.push(c); return c; };
  // Cast the film and have the TV play it, so the Mac has seen the TV holding it. `at`: the last place it reports.
  const casting = async (at) => {
    const c = await connect(null);
    svc.play('lg-1', { ...FILM, url: 'http://mac/a.m3u8' });
    await until('the load', () => c.msgs.some((m) => m.type === 'load'));
    c.report('loaded', { ...FILM, durationSec: 5000 });
    c.report('state', { ...FILM, state: 'playing' });
    await until('the film playing', () => mac.ctx.activeReceiver && mac.ctx.activeReceiver.confirmed);
    if (at != null) {
      const heard = new Promise((r) => svc.once('position', r));
      c.report('position', { ...FILM, currentTime: at, durationSec: 5000, paused: false });
      await heard;
    }
    c.drop();
    await until('the drop', () => svc.targets()[0].status === 'offline');
    lists.length = 0;
  };
  try { await fn({ svc, lists, stopped, mac, connect, casting }); } finally {
    open.forEach((c) => c.drop()); svc.stop();
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { withMac, until, FILM };
