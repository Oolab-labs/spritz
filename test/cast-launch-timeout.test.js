'use strict';

// Casting to the LG while the Spritz Receiver app is open: the TV accepts the Cast connection at once,
// but switching from our app to the Cast app took 11.9 s (measured 2026-12-17). One 12 s timer covered
// connect, launch AND load, so when the launch ran long Spritz decided the TV was asleep, tore the
// connection down mid-launch, sent a wake packet and started over, then failed again: ~28 s and two
// failures before the viewer saw anything. A TV that answered the connection is not asleep. The connect
// keeps its 12 s limit and its wake-and-retry; the launch and load get their own, longer limit and never
// trigger a wake.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');

function fakeCastLib({ connects = true } = {}) {
  const made = { clients: [], launches: [], loads: [], closed: 0 };
  class Player extends EventEmitter {
    constructor() { super(); this.media = new EventEmitter(); this.media.send = () => {}; }
    load(info, opts, cb) { made.loads.push(info.contentId); queueMicrotask(() => cb(null, { playerState: 'PLAYING', currentTime: 0, media: { contentId: info.contentId } })); }
    stop(cb) { if (cb) cb(); }
  }
  class Client extends EventEmitter {
    constructor() { super(); this.client = null; made.clients.push(this); }
    connect(_host, cb) { if (!connects) return; this.client = new EventEmitter(); queueMicrotask(cb); }
    // The launch is held until the test says the TV finished switching apps.
    launch(_app, cb) { made.launches.push(() => cb(null, new Player())); }
    close() { made.closed++; this.client = null; }
    setVolume(_v, cb) { if (cb) cb(); }
  }
  return { lib: { Client, DefaultMediaReceiver: function DefaultMediaReceiver() {} }, made };
}

async function withFakeCast(t, opts, fn) {
  const { lib, made } = fakeCastLib(opts);
  const resolved = require.resolve('castv2-client');
  const prior = require.cache[resolved];
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: lib };
  const castPath = require.resolve('../src/main/cast');
  delete require.cache[castPath];
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const cast = require('../src/main/cast')();
  cast.on('error', () => {}); // main.js listens; an EventEmitter error with no listener throws
  try { await fn(cast, made); }
  finally {
    try { cast.teardown(); } catch (e) {}
    t.mock.timers.reset();
    delete require.cache[castPath];
    if (prior) require.cache[resolved] = prior; else delete require.cache[resolved];
  }
}

// Not a dotted quad, so the wake path finds no MAC and sends nothing on the network.
const HOST = 'tv.test';
const media = { url: 'http://192.168.1.6:1/stream.mp4', contentType: 'video/mp4', title: 'Film', currentTime: 0 };
const flush = () => new Promise((r) => setImmediate(r));

test('a launch that takes longer than 12 s is waited for, not torn down as an asleep TV', async (t) => {
  await withFakeCast(t, {}, async (cast, made) => {
    let result = null;
    cast.load(HOST, media, (e) => { result = e || 'ok'; });
    await flush();
    assert.equal(made.launches.length, 1, 'connected and asked the TV to launch the Cast app');
    t.mock.timers.tick(14000);                     // the TV is still switching apps
    await flush();
    assert.equal(made.clients.length, 1, 'gave up on a TV that answered and started over');
    assert.equal(made.closed, 0, 'closed the connection mid-launch');
    assert.equal(result, null);
    made.launches[0]();                            // the Cast app is up
    await flush(); await flush();
    assert.deepEqual(made.loads, [media.url]);
    assert.equal(result, 'ok');
  });
});

test('a launch that never finishes fails on its own limit, without a wake and retry', async (t) => {
  await withFakeCast(t, {}, async (cast, made) => {
    let result = null;
    cast.load(HOST, media, (e) => { result = e || 'ok'; });
    await flush();
    t.mock.timers.tick(45000);
    await flush();
    assert.ok(result instanceof Error, 'a stuck launch must still end');
    assert.match(result.message, /launch/i);
    assert.equal(made.clients.length, 1, 'a TV that answered is not asleep: no wake and retry');
  });
});

test('a TV that never answers still gets the wake-and-retry after 12 s', async (t) => {
  await withFakeCast(t, { connects: false }, async (cast, made) => {
    cast.load(HOST, media, () => {});
    t.mock.timers.tick(12000);
    await flush();                                  // wake() finds no MAC for this host and calls back
    t.mock.timers.tick(4000);
    await flush();
    assert.equal(made.clients.length, 2, 'the asleep-TV retry is gone');
  });
});

test('each step of a fresh connection is reported with its time, so a slow launch can be told from a slow connect', async (t) => {
  await withFakeCast(t, {}, async (cast, made) => {
    const steps = [];
    cast.on('connect-step', (e) => steps.push(e.step));
    cast.load(HOST, media, () => {});
    await flush();
    t.mock.timers.tick(14000);
    made.launches[0]();
    await flush();
    assert.deepEqual(steps, ['connecting', 'connected', 'launched']);
  });
});
