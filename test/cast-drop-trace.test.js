'use strict';

// Why does the LG close Spritz's Chromecast connection?
//
// Measured on 2026-12-17 (rc.20 debug logs): the LG closed the Cast socket about 3.5 s after six
// fresh connections, three in a row at 08:40 and three at 09:06. Each drop restarted the film, which
// is the "loop" a viewer sees. The log could say only that the connection closed, and it said
// "0 reconnect(s) so far" every time, because cast.js resets that counter on each successful load.
// It never said what the TV did last, whether the socket ended cleanly, or how long it had been up.
//
// These tests drive the real cast.js over a stand-in with castv2's shape where it matters: the
// PlatformSender keeps its castv2 Client at `.client`; that client emits 'message' with
// (sourceId, destinationId, namespace, data), sends with send(...) of the same shape, and holds a
// TLS socket that can 'end' (the TV's clean FIN) or fail with an error code before 'close'.

const { test } = require('node:test');
const assert = require('assert');
const { EventEmitter } = require('events');

const NS = {
  connection: 'urn:x-cast:com.google.cast.tp.connection',
  heartbeat: 'urn:x-cast:com.google.cast.tp.heartbeat',
  receiver: 'urn:x-cast:com.google.cast.receiver',
  media: 'urn:x-cast:com.google.cast.media',
};

function fakeCastLib() {
  const made = { clients: [], players: [] };
  class Player extends EventEmitter {
    constructor(owner) { super(); this.owner = owner; this.media = new EventEmitter(); this.media.send = () => {}; made.players.push(this); }
    load(info, opts, cb) {
      if (!this.owner.client) throw new TypeError("Cannot read properties of null (reading 'send')");
      // What castv2-client does on the wire: a LOAD on the media namespace.
      this.owner.client.send('client-1', 'transport-1', NS.media, JSON.stringify({ type: 'LOAD', media: { contentId: info.contentId } }));
      setImmediate(() => cb(null, { playerState: 'PLAYING', currentTime: opts.currentTime || 0, media: { contentId: info.contentId } }));
    }
    stop(cb) { if (cb) cb(); }
  }
  class Client extends EventEmitter {
    constructor() { super(); this.client = null; made.clients.push(this); }
    connect(_host, cb) {
      const inner = new EventEmitter();
      inner.socket = new EventEmitter();
      inner.sent = [];
      inner.send = (src, dst, ns, data) => { inner.sent.push({ src, dst, ns, data }); };
      this.client = inner;
      setImmediate(cb);
    }
    launch(_app, cb) { setImmediate(() => cb(null, new Player(this))); }
    // The TV speaking: a message arriving on the socket.
    tvSays(src, ns, payload) { this.client.emit('message', src, 'sender-0', ns, JSON.stringify(payload)); }
    // The TV closing the socket: an optional clean FIN or socket error first, then castv2 nulls the
    // socket and emits 'close' on its inner client only.
    tvClosesSocket({ end = false, error = null } = {}) {
      const inner = this.client;
      if (end) inner.socket.emit('end');
      if (error) inner.socket.emit('error', error);
      inner.socket.emit('close', !!error);
      inner.socket = null; this.client = null; inner.emit('close');
    }
    close() { const inner = this.client; if (inner) { inner.socket = null; this.client = null; inner.emit('close'); } }
    setVolume(_v, cb) { if (cb) cb(); }
  }
  return { lib: { Client, DefaultMediaReceiver: function DefaultMediaReceiver() {} }, made };
}

async function withFakeCast(fn) {
  const { lib, made } = fakeCastLib();
  const resolved = require.resolve('castv2-client');
  const prior = require.cache[resolved];
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: lib };
  const castPath = require.resolve('../src/main/cast');
  delete require.cache[castPath];
  const cast = require('../src/main/cast')();
  try { await fn(cast, made); }
  finally {
    try { cast.teardown(); } catch (e) {}
    delete require.cache[castPath];
    if (prior) require.cache[resolved] = prior; else delete require.cache[resolved];
  }
}

const HOST = '192.168.1.6';
const SECRET_URL = 'http://192.168.1.6:59754/mkv/7f5e71916f231a12fce3da735c48d434';
const pipe = (url, at) => ({ url, contentType: 'video/mp4', title: 'Film', livePipe: true, currentTime: at });
const load = (cast, media) => new Promise((resolve) => cast.load(HOST, media, (e) => resolve(e || null)));

test('a drop reports what the TV said last, and that the socket ended cleanly', () => withFakeCast(async (cast, made) => {
  const closed = [];
  cast.on('connection-closed', (e) => closed.push(e));
  assert.equal(await load(cast, pipe(SECRET_URL, 600)), null);
  const c = made.clients.at(-1);
  c.tvSays('receiver-0', NS.heartbeat, { type: 'PING' });
  c.tvSays('receiver-0', NS.connection, { type: 'CLOSE', reasonCode: 5 });
  c.tvClosesSocket({ end: true });

  assert.equal(closed.length, 1);
  const t = closed[0].trace;
  assert.ok(t, 'the drop carries a trace');
  assert.equal(typeof t.sinceConnectMs, 'number', 'time since the connection opened');
  assert.equal(t.socket.end, true, 'the TV ended the socket cleanly (FIN)');
  assert.equal(t.socket.error, null);
  const last = t.last.at(-1);
  assert.deepEqual({ dir: last.dir, ns: last.ns, type: last.type, from: last.from, reasonCode: last.reasonCode },
    { dir: 'in', ns: 'connection', type: 'CLOSE', from: 'receiver-0', reasonCode: 5 });
  assert.ok(t.last.some((m) => m.dir === 'in' && m.ns === 'heartbeat' && m.type === 'PING'), 'the PING before it is there too');
}));

test('a drop lists what Spritz sent, by message type only', () => withFakeCast(async (cast, made) => {
  const closed = [];
  cast.on('connection-closed', (e) => closed.push(e));
  assert.equal(await load(cast, pipe(SECRET_URL, 600)), null);
  made.clients.at(-1).tvClosesSocket();
  const t = closed[0].trace;
  assert.ok(t.last.some((m) => m.dir === 'out' && m.ns === 'media' && m.type === 'LOAD'), 'the LOAD Spritz sent is listed');
  assert.ok(!JSON.stringify(closed[0]).includes('7f5e71916f231a12fce3da735c48d434'), 'no payload, so no stream token, reaches the log');
}));

test('a socket error before the close is reported with its code', () => withFakeCast(async (cast, made) => {
  const closed = [];
  cast.on('connection-closed', (e) => closed.push(e));
  assert.equal(await load(cast, pipe(SECRET_URL, 600)), null);
  const err = Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
  made.clients.at(-1).tvClosesSocket({ error: err });
  assert.equal(closed[0].trace.socket.error, 'ECONNRESET');
  assert.equal(closed[0].trace.socket.end, false);
}));

test('repeated drops are counted, not reported as zero each time', () => withFakeCast(async (cast, made) => {
  const closed = [];
  cast.on('connection-closed', (e) => closed.push(e));
  cast.on('reconnect', () => {}); // the app's job; not under test here
  for (let i = 0; i < 3; i++) {
    assert.equal(await load(cast, pipe(SECRET_URL + i, 600)), null);
    made.players.at(-1).emit('status', { playerState: 'PLAYING', currentTime: 2, media: { contentId: SECRET_URL + i } });
    made.clients.at(-1).tvClosesSocket();
  }
  assert.deepEqual(closed.map((e) => e.drops), [1, 2, 3], 'the third drop in a row says so');
}));

test('a connection error such as a missed keep-alive is reported with its trace', () => withFakeCast(async (cast, made) => {
  const errors = [];
  cast.on('connection-error', (e) => errors.push(e));
  cast.on('reconnect', () => {});
  assert.equal(await load(cast, pipe(SECRET_URL, 600)), null);
  made.clients.at(-1).emit('error', new Error('Device timeout'));
  assert.equal(errors.length, 1);
  assert.equal(errors[0].message, 'Device timeout');
  assert.equal(typeof errors[0].trace.sinceConnectMs, 'number');
}));

test('the log line names how the socket ended and the last messages', () => {
  const { describe } = require('../src/main/cast-drop-trace');
  const line = describe({ sinceConnectMs: 3512, sinceLastInMs: 40, socket: { end: true, error: null },
    last: [{ t: 3000, dir: 'out', to: 'transport-1', ns: 'media', type: 'GET_STATUS' },
           { t: 3472, dir: 'in', from: 'receiver-0', ns: 'connection', type: 'CLOSE', reasonCode: 5 }] });
  assert.match(line, /clean end from the TV/);
  assert.match(line, /3512ms after connecting/);
  assert.match(line, />transport-1 media:GET_STATUS @3000ms, <receiver-0 connection:CLOSE\(5\) @3472ms/);
  assert.equal(describe(null), '', 'nothing extra when there is no trace');
});
