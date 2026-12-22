'use strict';

// Edge-case hunt 2026-12-22, bug 3, seen on the LG 3 times out of 3: after a dropped connection the TV still showed its
// Episodes list, but the Mac had filed that list under the old connection. A pick was dropped without an answer and the
// TV ended up saying the Mac "isn't answering". The list now belongs to the film the TV should hold.

const { test } = require('node:test');
const assert = require('assert');
const { withMac, until, FILM } = require('./helpers/receiver-mac');

const names = (n, show = 'Show') => Array.from({ length: n }, (_, i) => show + '.S01E' + String(i + 1).padStart(3, '0') + '.mkv');
const load = { ...FILM, url: 'http://mac/a.m3u8' };
const lists = (c) => c.msgs.filter((m) => m.type === 'episodes');
const settle = () => new Promise((r) => setTimeout(r, 120));

// A film with its episode list on the TV, then the connection dropped.
async function dropped({ svc, connect }, list = { mediaId: 'm1', names: names(5), now: 0 }, before = () => {}) {
  const picks = []; svc.on('episodes-play', (e) => picks.push(e.play));
  const c = await connect(null);
  svc.play('lg-1', load); await until('the load', () => c.msgs.some((m) => m.type === 'load'));
  svc.command('lg-1', 'episodes', list); await until('the list', () => lists(c).length === 1);
  before(c); c.drop(); await until('the drop', () => svc.targets()[0].status === 'offline');
  return { picks, first: lists(c)[0] };
}
const holding = { ...FILM, currentTime: 60, state: 'playing' };

test('an episode picked after the TV reconnects reaches the Mac', async () => {
  await withMac(async (m) => {
    const { picks } = await dropped(m);
    const c = await m.connect(holding);
    c.report('episodesPlay', { mediaId: 'm1', play: 2 });
    await until('the pick', () => picks.length); assert.deepEqual(picks, [2]);
    assert.equal(lists(c).length, 0, 'the TV kept its list, so it needs no second one');
  });
});

test('in a long list the picked row is still the right episode', async () => {
  await withMac(async (m) => {
    const { picks, first } = await dropped(m, { mediaId: 'm1', names: names(300), now: 250 });
    const c = await m.connect(holding);
    c.report('episodesPlay', { mediaId: 'm1', play: first.now + 1 });
    await until('the pick', () => picks.length); assert.deepEqual(picks, [251]);
  });
});

test('a TV that comes back without the film gets its list again after the film, and a pick works', async () => {
  await withMac(async (m) => {
    const { picks, first } = await dropped(m);
    const c = await m.connect(null);
    await until('the list', () => lists(c).length === 1);
    const types = c.msgs.map((x) => x.type); assert.ok(types.indexOf('load') < types.indexOf('episodes'));
    assert.deepEqual([lists(c)[0].items, lists(c)[0].now, lists(c)[0].mediaId], [first.items, first.now, 'm1']);
    c.report('episodesPlay', { mediaId: 'm1', play: 3 });
    await until('the pick', () => picks.length); assert.deepEqual(picks, [3]);
  });
});

test('the same film sent again from another point keeps its list through a drop', async () => {
  await withMac(async (m) => {
    const { picks } = await dropped(m, undefined, () => m.svc.play('lg-1', { ...load, epoch: 'e2' }));
    const c = await m.connect({ ...holding, epoch: 'e2' });
    c.report('episodesPlay', { mediaId: 'm1', play: 1 });
    await until('the pick', () => picks.length); assert.deepEqual(picks, [1]);
  });
});

test('another film does not inherit the list of the one before', async () => {
  await withMac(async (m) => {
    const { picks } = await dropped(m, undefined, () => m.svc.play('lg-1', { ...load, mediaId: 'm2' }));
    const c = await m.connect(null);
    await until('the load', () => c.msgs.some((x) => x.type === 'load')); await settle();
    assert.equal(lists(c).length, 0);
    c.report('episodesPlay', { mediaId: 'm1', play: 1 }); await settle();
    assert.deepEqual(picks, []);
  });
});
