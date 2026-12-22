'use strict';
// Choosing another film ends the old stream while the TV still plays it. The TV's player fails on the old film and
// the TV says "idle, no film". On an LG that arrived just after the Mac had sent the new film, was read as Stop on
// the remote, and the Mac tore down the new stream: "Can't play", format error (5 of 5 failures, 2026-12-22).

const test = require('node:test');
const assert = require('assert');
const { withMac, until, FILM } = require('./helpers/receiver-mac');

const NEXT = { mediaId: 'm2', epoch: 'e2' };
const IDLE = { mediaId: null, state: 'idle' };
const loads = (c, id) => c.msgs.filter((m) => m.type === 'load' && m.mediaId === id).length;
// What the TV reports for a load, in its own order.
const plays = (c, film) => {
  c.report('state', { ...film, state: 'loading' });
  c.report('loaded', { ...film, durationSec: 5000 });
  c.report('state', { ...film, state: 'playing' });
};
const settle = () => new Promise((r) => setTimeout(r, 60));

// The TV plays the first film; then the Mac sends the next one.
async function switching({ svc, connect }) {
  const c = await connect(null);
  svc.play('lg-1', { ...FILM, url: 'http://mac/a.m3u8' });
  await until('the first load', () => loads(c, 'm1'));
  plays(c, FILM);
  await until('the first film playing', () => svc.targets()[0].playback.state === 'playing');
  svc.play('lg-1', { ...NEXT, url: 'http://mac/b.m3u8' });
  await until('the next load', () => loads(c, 'm2'));
  return c;
}

test('idle from the old film, arriving after the next film was sent, does not stop the next film', () => withMac(async (mac) => {
  const c = await switching(mac);
  c.report('state', IDLE);
  plays(c, NEXT);
  await until('the next film playing', () => { const p = mac.svc.targets()[0].playback; return p.mediaId === 'm2' && p.state === 'playing'; });
  assert.deepStrictEqual(mac.stopped, []);
}));

test('after that late idle, the Mac still sends the next film to a TV that drops and comes back', () => withMac(async (mac) => {
  const c = await switching(mac);
  c.report('state', IDLE);
  await settle();
  c.drop();
  await until('the drop', () => mac.svc.targets()[0].status === 'offline');
  const again = await mac.connect(null);
  await until('the next film again', () => loads(again, 'm2'));
  assert.deepStrictEqual(mac.stopped, []);
}));

test('Stop on the remote once the next film has loaded still stops it, once', () => withMac(async (mac) => {
  const c = await switching(mac);
  c.report('state', IDLE);
  plays(c, NEXT);
  c.report('state', IDLE);
  await until('the stop', () => mac.stopped.length);
  await settle();
  assert.strictEqual(mac.stopped.length, 1);
}));

test('Stop on the remote before the next film is sent still stops', () => withMac(async (mac) => {
  const c = await mac.connect(null);
  mac.svc.play('lg-1', { ...FILM, url: 'http://mac/a.m3u8' });
  await until('the load', () => loads(c, 'm1'));
  plays(c, FILM);
  c.report('state', IDLE);
  await until('the stop', () => mac.stopped.length);
  assert.strictEqual(mac.stopped.length, 1);
}));

test('the same film sent again on a new transport is not stopped by the old one going idle', () => withMac(async (mac) => {
  const c = await mac.connect(null);
  mac.svc.play('lg-1', { ...FILM, url: 'http://mac/a.m3u8' });
  await until('the load', () => loads(c, 'm1'));
  plays(c, FILM);
  await until('playing', () => mac.svc.targets()[0].playback.state === 'playing');
  mac.svc.play('lg-1', { ...FILM, epoch: 'e2', url: 'http://mac/a2.m3u8' });
  await until('the second load', () => loads(c, 'm1') === 2);
  c.report('state', IDLE);
  plays(c, { ...FILM, epoch: 'e2' });
  await until('playing again', () => mac.svc.targets()[0].playback.epoch === 'e2');
  assert.deepStrictEqual(mac.stopped, []);
}));
