'use strict';
// The Mac tells the Spritz TV app when its Next episode button comes up (`nextbutton`), and the TV's press comes back
// as the Up next card's "play", naming the film. The real service on a real socket, with a scripted TV.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const proto = require('../src/main/receiver-protocol');
const { withMac, until, FILM } = require('./helpers/receiver-mac');

const env = (o) => JSON.stringify(Object.assign({ v: proto.PROTOCOL_VERSION, type: 'nextbutton', sid: 's', mediaId: 'm1' }, o));
const load = { ...FILM, url: 'http://mac/a.m3u8' };
const holding = { ...FILM, currentTime: 60, state: 'playing' };
const words = (c) => c.msgs.filter((m) => m.type === 'nextbutton').map(({ mediaId, sec, title, queue, none }) => none ? { mediaId, none } : { mediaId, sec, title, queue });
const settle = () => new Promise((r) => setTimeout(r, 120));
const SAID = { mediaId: 'm1', sec: 2800, title: 'Show.S01E02', queue: false }, HEARD = { mediaId: 'm1', sec: 2800, title: 'Show · S01E02', queue: false };

// A film on the TV and the Mac's word about the next one, then the connection dropped.
async function dropped({ svc, connect }, before = () => {}) {
  const c = await connect(null);
  svc.play('lg-1', load); await until('the load', () => c.msgs.some((m) => m.type === 'load'));
  svc.command('lg-1', 'nextbutton', SAID); await until('the word', () => words(c).length === 1);
  before(c); c.drop(); await until('the drop', () => svc.targets()[0].status === 'offline');
  return c;
}

test('protocol: a second, or nothing follows; anything else is refused', () => {
  assert.equal(proto.parse(env({ sec: 2800, title: 'Show · S01E02', queue: true })).ok, true);
  assert.equal(proto.parse(env({ sec: 0 })).ok, true);
  assert.equal(proto.parse(env({ none: true })).ok, true);
  for (const bad of [{}, { sec: -1 }, { sec: '2800' }, { sec: null }, { sec: 5, title: 7 }, { sec: 5, title: 'x'.repeat(257) }, { sec: 5, queue: 'yes' }, { none: 1 }, { sec: 5, mediaId: null }, { sec: 5, mediaId: '' }]) {
    assert.equal(proto.parse(env(bad)).ok, false, JSON.stringify(bad));
  }
  assert.ok(proto.POST_AUTH_ONLY.includes('nextbutton'), 'never to a TV that has not proved itself');
});

test('the TV hears it, with the next one named as it names films, and hears when nothing follows', async () => {
  await withMac(async ({ svc, connect }) => {
    const c = await connect(null); svc.play('lg-1', load);
    assert.equal(svc.command('lg-1', 'nextbutton', SAID).ok, true);
    svc.command('lg-1', 'nextbutton', { mediaId: 'm1', none: true });
    await until('both', () => words(c).length === 2);
    assert.deepEqual(words(c), [HEARD, { mediaId: 'm1', none: true }]);
    assert.equal(svc.command('lg-1', 'nextbutton', { mediaId: 'm1', sec: NaN }).ok, false);
  });
});

test('a TV that comes back hears it again, with or without the film still on it', async () => {
  for (const playing of [holding, null]) {
    await withMac(async (m) => {
      await dropped(m); const c = await m.connect(playing);
      await until('the word', () => words(c).length === 1); await settle();
      assert.deepEqual(words(c), [HEARD]);
      if (!playing) { const types = c.msgs.map((x) => x.type); assert.ok(types.indexOf('load') < types.indexOf('nextbutton')); }
    });
  }
});

test('said while the TV was away: it hears the latest when it is back', async () => {
  await withMac(async (m) => {
    await dropped(m);
    assert.equal(m.svc.command('lg-1', 'nextbutton', { ...SAID, sec: 2750 }).ok, false, 'not there');
    const c = await m.connect(holding); await until('the word', () => words(c).length); await settle();
    assert.deepEqual(words(c).map((x) => x.sec), [2750]);
  });
});

test('the same film sent again from another point keeps it; another film does not inherit it', async () => {
  await withMac(async (m) => {
    await dropped(m, () => m.svc.play('lg-1', { ...load, epoch: 'e2' }));
    const c = await m.connect({ ...holding, epoch: 'e2' }); await until('the word', () => words(c).length === 1);
  });
  await withMac(async (m) => {
    await dropped(m, () => m.svc.play('lg-1', { ...load, mediaId: 'm2' }));
    const c = await m.connect(null); await until('the load', () => c.msgs.some((x) => x.type === 'load')); await settle();
    assert.deepEqual(words(c), []);
  });
});

test('the press reaches the window with its film and number; an older TV app\'s answer still does', async () => {
  await withMac(async ({ svc, connect }) => {
    const got = []; svc.on('upnext-choice', (e) => got.push(e));
    const c = await connect(null); svc.play('lg-1', load);
    c.report('upnextChoice', { choice: 'play', mediaId: 'm1', req: 7 }); c.report('upnextChoice', { choice: 'cancel' });
    await until('both', () => got.length === 2);
    assert.deepEqual(got, [{ receiverId: 'lg-1', choice: 'play', mediaId: 'm1', req: 7 }, { receiverId: 'lg-1', choice: 'cancel' }]);
  });
});
