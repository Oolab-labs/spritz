'use strict';

// Edge-case hunt 2026-12-22, bug 2, seen on the LG: Stop pressed on the TV while it was out of touch never reached the
// Mac, so the film the viewer had stopped started again when the connection came back. The TV now says in its greeting
// what was last stopped there, and how long ago. The real TV page on one end, the real service on the other.

const { test } = require('node:test');
const assert = require('assert');
const proto = require('../src/main/receiver-protocol');
const { withMac, until, FILM } = require('./helpers/receiver-mac');
const { tv, film } = require('./helpers/tv-page');

const load = { ...FILM, url: 'http://mac/a.m3u8' };
const loads = (c) => c.msgs.filter((m) => m.type === 'load').length;
const settle = () => new Promise((r) => setTimeout(r, 150));
// What the real page says when it greets a Mac.
const greeting = (t) => {
  t.sent.length = 0;
  t.msg({ type: 'hello', sid: 's', nonce: 'n' });
  return JSON.parse(JSON.stringify(t.sent.find(([type]) => type === 'hello')[1]));
};

test('the TV says what was stopped there, and how long ago', () => {
  const t = tv(); film(t);
  t.press('STOP'); t.tick(5000);
  const g = greeting(t);
  assert.equal(g.playing, null);
  assert.deepEqual(g.stopped, { mediaId: 'm1', agoMs: 5000 });
  assert.equal(proto.parse(proto.serialize({ v: 1, type: 'hello', sid: 's', t: 1, ...g })).ok, true);
});

test('the TV app being closed and opened again does not lose the Stop', () => {
  const t = tv(); film(t); t.press('STOP');
  const again = tv();
  for (const k of [t.run('STOPPED_KEY')]) again.w.localStorage.setItem(k, t.w.localStorage.getItem(k));
  assert.equal(greeting(again).stopped.mediaId, 'm1');
});

test('a film sent to the TV after the Stop leaves nothing to say, and nor does a TV that never stopped one', () => {
  const t = tv();
  assert.equal(greeting(t).stopped, null);
  film(t); t.press('STOP'); t.run('authed=true'); film(t, 'm2');
  assert.equal(greeting(t).stopped, null, 'while a film plays');
  t.run("media = { id: null, url: null, title: null }"); // the film failed: not something the viewer stopped
  assert.equal(greeting(t).stopped, null);
});

test('a film stopped on the TV while it was out of touch stays stopped, and the Mac takes it back', async () => {
  await withMac(async ({ svc, stopped, mac, connect, casting }) => {
    await casting();
    const t = tv(); film(t); t.press('STOP');
    const c = await connect(null, { stopped: greeting(t).stopped });
    await settle();
    assert.equal(loads(c), 0, 'the film the viewer stopped was sent to the TV again');
    assert.equal(mac.ctx.released, 1, 'the Mac still thinks it is casting');
    assert.deepEqual(stopped, [{ receiverId: 'lg-1' }], 'the TV is offered the place it stopped at by whoever hears this');
    assert.equal(svc.targets()[0].playback.state, 'idle');
  });
});

test('the same film cast again after the Stop still plays, even if the TV drops before it arrives', async () => {
  await withMac(async ({ svc, connect, casting }) => {
    await casting();
    const c = await connect(null, { stopped: { mediaId: 'm1', agoMs: 0 } }); await settle();
    svc.play('lg-1', load);
    await until('the new cast', () => loads(c) === 1);
    await settle(); c.drop(); await until('the drop', () => svc.targets()[0].status === 'offline');
    const back = await connect(null, { stopped: { mediaId: 'm1', agoMs: 60000 } });
    await until('the film being sent again', () => loads(back) === 1);
  });
});

test('a Stop of another film does not stop this one', async () => {
  await withMac(async ({ connect, casting, mac }) => {
    await casting();
    const c = await connect(null, { stopped: { mediaId: 'other', agoMs: 0 } });
    await until('the film being sent again', () => loads(c) === 1);
    assert.equal(mac.ctx.released, 0);
  });
});

test('an older TV app that says nothing about a Stop is sent the film again, as before', async () => {
  await withMac(async ({ connect, casting }) => {
    await casting();
    const c = await connect(null);
    await until('the film being sent again', () => loads(c) === 1);
  });
});

test('a TV that is playing is never treated as stopped', async () => {
  await withMac(async ({ mac, stopped, connect, casting }) => {
    await casting();
    await connect({ ...FILM, currentTime: 120, state: 'playing' }, { stopped: { mediaId: 'm1', agoMs: 0 } });
    await until('the film to be followed', () => mac.ctx.st.currentTime === 120);
    assert.equal(mac.ctx.released, 0); assert.deepEqual(stopped, []);
  });
});

test('a greeting with a malformed Stop is refused', () => {
  const ok = (stopped) => proto.parse(proto.serialize({ ...proto.helloFrom('s', { receiverId: 'lg-1' }), stopped })).ok;
  for (const good of [null, { mediaId: 'm1', agoMs: 0 }]) assert.equal(ok(good), true);
  for (const bad of ['m1', [], {}, { mediaId: 1, agoMs: 0 }, { mediaId: 'm1' }, { mediaId: 'm1', agoMs: -1 }, { mediaId: 'm1', agoMs: '5' }]) assert.equal(ok(bad), false, JSON.stringify(bad));
});
