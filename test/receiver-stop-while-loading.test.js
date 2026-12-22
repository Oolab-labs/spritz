'use strict';
// Stop, or Back, on the TV before the picture appears. The Mac counted a film as held only once it had loaded, so it
// ignored the TV's "idle, no film" and sat on "Playing on TV" with nothing playing anywhere (LG, 3 of 3, 2026-12-22).
// The real service on a real socket, feeding the real window functions out of renderer.js.

const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { withMac, until, FILM } = require('./helpers/receiver-mac');

const IDLE = { mediaId: null, state: 'idle' };
const settle = () => new Promise((r) => setTimeout(r, 60));
const src = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const fn = (name) => { const a = src.indexOf('function ' + name + '('), b = src.indexOf('}\n', a), e = src.indexOf('\n}\n', a); return src.slice(a, src.slice(a, b).includes('\n') ? e + 2 : b + 1); };

// The window with the film just sent to the TV and not yet confirmed.
function win(svc, over) {
  const released = [];
  const ctx = { engine: 'receiver', sourceIntent: 1, activeReceiver: { id: 'lg-1', source: 1, mediaId: 'm1' }, receiverTargets: [], receiverAdvanceId: null,
    STOPPED_ON_TV: 'stopped', tvRequest: { done() {} }, seek: {}, st: {}, showIcon() {}, updateRemoteTime() {}, castReached() {}, receiverFinished() {}, ...over };
  ctx.releaseFromReceiver = (why) => { released.push(why); ctx.activeReceiver = null; };
  vm.createContext(ctx);
  vm.runInContext(['syncReceiverPlayback', 'receiverStopped', 'receiverClosed'].map(fn).join('\n'), ctx);
  svc.on('targets', (list) => { ctx.receiverTargets = list; ctx.syncReceiverPlayback(); });
  // As main.js passes it on, and as the window's event handler calls it.
  svc.on('playback-stopped', (e) => (e.closed ? ctx.receiverClosed(e.receiverId, e.lost, e.mediaId) : ctx.receiverStopped(e.receiverId, e.mediaId)));
  return { ctx, released };
}
async function loading({ svc, connect }) {
  const c = await connect(null);
  svc.play('lg-1', { ...FILM, url: 'http://mac/a.m3u8' });
  await until('the load', () => c.msgs.some((m) => m.type === 'load'));
  c.report('state', { ...FILM, state: 'loading' });
  await until('loading', () => svc.targets()[0].playback.state === 'loading');
  return c;
}

test('Stop on the TV while the film loads gives the film back to the Mac', () => withMac(async (mac) => {
  const w = win(mac.svc), c = await loading(mac);
  c.report('state', IDLE);
  await until('the Mac to take it back', () => w.released.length);
  await settle();
  assert.strictEqual(w.released.length, 1);
  assert.strictEqual(mac.stopped.length, 1);
}));

test('a film stopped while loading is not sent again when the TV reconnects', () => withMac(async (mac) => {
  const c = await loading(mac);
  c.report('state', IDLE);
  await until('the stop', () => mac.stopped.length);
  c.drop();
  await until('the drop', () => mac.svc.targets()[0].status === 'offline');
  const again = await mac.connect(null);
  await settle();
  assert.strictEqual(again.msgs.filter((m) => m.type === 'load').length, 0);
}));

test('Stop after the film has loaded still gives it back, once', () => withMac(async (mac) => {
  const w = win(mac.svc), c = await loading(mac);
  c.report('loaded', { ...FILM, durationSec: 5000 });
  c.report('state', { ...FILM, state: 'playing' });
  await until('confirmed', () => w.ctx.activeReceiver.confirmed);
  c.report('state', IDLE);
  await until('the Mac to take it back', () => w.released.length);
  await settle();
  assert.strictEqual(w.released.length, 1);
}));

test('a film that fails while loading is a failure, not a Stop', () => withMac(async (mac) => {
  const c = await loading(mac);
  c.report('error', { ...FILM, code: '4', message: 'Format error', fatal: true });
  c.report('state', IDLE);
  await settle();
  assert.deepStrictEqual(mac.stopped, []);
}));

test('an idle TV that has not yet answered the load does not stop it', () => withMac(async (mac) => {
  const w = win(mac.svc), c = await mac.connect(null);
  mac.svc.play('lg-1', { ...FILM, url: 'http://mac/a.m3u8' });
  await until('the load', () => c.msgs.some((m) => m.type === 'load'));
  c.report('state', IDLE);
  await settle();
  assert.deepStrictEqual([mac.stopped, w.released], [[], []]);
}));

test('the window lets go only of the film that was stopped', () => {
  const svc = { on() {} };
  const stop = (over, mediaId) => { const w = win(svc, over); w.ctx.receiverStopped('lg-1', mediaId); return w.released.length; };
  assert.strictEqual(stop({}, 'm1'), 1);
  assert.strictEqual(stop({}, 'm2'), 0, 'another film');
  assert.strictEqual(stop({ sourceIntent: 2 }, 'm1'), 0, 'the Mac is already opening something else');
  const quit = win(svc); quit.ctx.receiverClosed('lg-1', undefined, 'm1');
  assert.strictEqual(quit.released.length, 1, 'the TV app quit while loading');
  const other = win(svc); other.ctx.receiverClosed('lg-1', undefined, 'm2');
  assert.strictEqual(other.released.length, 0);
});

test('main tells the window which film was stopped', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  const a = main.indexOf("receivers.on('playback-stopped'"), b = main.indexOf('\n    });', a), sent = [];
  let handler = null;
  vm.runInNewContext(main.slice(a, b + 8), { receivers: { on: (_, f) => { handler = f; }, announceLast() {} }, retireReceiverRequest() {}, send: (_, m) => sent.push(m), setTimeout() {} });
  handler({ receiverId: 'lg-1', mediaId: 'm1' }); handler({ receiverId: 'lg-1', mediaId: 'm1', closed: true });
  assert.deepStrictEqual(sent.map((m) => [m.type, m.mediaId]), [['stopped', 'm1'], ['closed', 'm1']]);
});
