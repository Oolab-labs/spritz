'use strict';
// Return to Mac while the TV is off the network. The service forgot the film but answered "not connected", which the
// window took for a refusal: it stayed on "Playing on TV", every retry failed the same way, and with the film forgotten
// the two-minute lost-contact hand-back no longer came. Found by simulated sessions (seed 30207, 2026-12-22).
// The real service on a real socket, with the real leaveReceiver out of renderer.js.
const test = require('node:test');
const assert = require('assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { withMac, until, FILM } = require('./helpers/receiver-mac');
const src = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const leave = src.slice(src.indexOf('async function leaveReceiver('), src.indexOf('// The receiver is already idle'));

function win(command) {
  const el = () => ({ classList: { add() {}, remove() {} } }), log = [];
  const ctx = { engine: 'receiver', sourceIntent: 1, receiverSelection: 0, activeReceiver: { id: 'lg-1', mediaId: 'm1', source: 1, position: 300 },
    setPlaybackEngine: (e) => { ctx.engine = e; }, document: { body: el() }, castOverlay: el(), volSlider: {}, muteBtn: {}, refreshCast() {},
    toast: (t) => log.push('toast ' + t), saveProgress() {}, restoreReceiverPosition: (p) => log.push('back at ' + p), soda: { receiver: { command: async (id, c) => command(id, c) } } };
  vm.createContext(ctx); vm.runInContext(leave, ctx);
  return { ctx, log };
}

test('Return to Mac with the TV off the network brings the film back at its place', () => withMac(async ({ svc, casting, connect }) => {
  await casting(); // ends with the connection dropped
  const w = win(svc.command);
  await w.ctx.leaveReceiver(true);
  assert.deepStrictEqual(w.log, ['back at 300']);
  assert.strictEqual(w.ctx.engine, 'mpv');
  assert.strictEqual(w.ctx.activeReceiver, null);
  const c = await connect(null);
  await new Promise((r) => setTimeout(r, 60));
  assert.strictEqual(c.msgs.filter((m) => m.type === 'load').length, 0, 'the TV is not sent the film when it returns');
}));

test('Return to Mac with the TV connected stops the TV, as before', () => withMac(async ({ svc, connect }) => {
  const c = await connect({ ...FILM, state: 'playing', currentTime: 300 });
  const w = win(svc.command);
  await w.ctx.leaveReceiver(true);
  await until('the stop', () => c.msgs.some((m) => m.type === 'stop'));
  assert.deepStrictEqual(w.log, ['back at 300']);
}));

test('a stop the Mac could not carry out still keeps the cast', async () => {
  const w = win(() => ({ ok: false, why: 'receiver service not started' }));
  await w.ctx.leaveReceiver(true);
  assert.strictEqual(w.ctx.engine, 'receiver');
  assert.match(w.log[0], /Could not stop/);
});

test('other commands to an absent TV are still plain failures', () => withMac(async ({ svc, casting }) => {
  await casting();
  assert.deepStrictEqual(svc.command('lg-1', 'pause'), { ok: false, why: 'receiver is not connected' });
}));
