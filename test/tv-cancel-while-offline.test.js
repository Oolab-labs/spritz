'use strict';
// The TV asks the Mac to open something, the connection drops, and the viewer presses Cancel or Back. The Mac never heard,
// and the film they had cancelled started on the TV once it was back (2026-12-22). The whole TV page and the whole Mac run.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pair, EPISODES } = require('./helpers/tv-with-mac');
const P = require('../src/main/receiver-protocol');
const [E1, E2] = EPISODES.map((p) => p.split('/').pop());

// How far the Mac has got: before the drop, while the TV is away, and what is left for when it is back.
const STAGES = {
  'still opening it': [[], [], ['opened', 'ready']],
  'preparing its stream': [['opened'], [], ['ready']],
  'sending it, into the dead connection': [['opened'], ['ready'], []]
};
const go = async (h, steps) => { for (const s of steps) await h[s](); };
const resume = async (h) => { h.tv.el('carry-resume').click(); await h.pass(200); assert.ok(h.tv.run('carryWaiting')); };
const fire = (h, ev) => h.tv.v.L[ev].slice().forEach((f) => f({}));
const filmAt = (h, currentTime, ended = false) => Object.assign(h.tv.v, { currentTime, ended });
async function firstEpisode(h) {
  h.mac.run('routeSource(' + JSON.stringify(EPISODES[0]) + ')'); await h.opened();
  h.mac.run('playOnReceiver(receiverTargets[0])'); await h.pass(200); await h.ready();
  fire(h, 'loadedmetadata'); fire(h, 'playing'); await h.pass(2000); assert.deepEqual(h.started, [E1]);
}
// The first episode plays on the TV and the next one is asked for there.
async function nextEpisode(h) {
  await firstEpisode(h);
  for (let i = 0; i < 2; i++) { h.tv.press('CHUP'); await h.pass(200); }
  assert.equal(h.tv.run('epState.phase'), 'starting');
}
const WAYS = {
  'Resume': resume,
  'CH+': nextEpisode,
  'a row in Episodes': async (h) => { await firstEpisode(h); h.tv.el('episodes-choice').click(); h.tv.press('DOWN'); h.tv.press('OK'); await h.pass(200); },
  'Play on Up next': async (h) => { await firstEpisode(h); filmAt(h, 1800, true); fire(h, 'ended'); await h.pass(1000); h.tv.el('upnext-go').click(); await h.pass(200); },
  'the Next episode button': async (h) => { await firstEpisode(h); filmAt(h, 1760); await h.pass(9000); h.tv.press('OK'); await h.pass(200); }
};
const lastLoad = (h) => h.told.filter((m) => m.type === 'load').pop();

for (const [stage, [before, away, after]] of Object.entries(STAGES)) for (const seen of [true, false]) {
  test('Resume, cancelled while the Mac was ' + stage + (seen ? '' : ', the TV unaware that nobody heard'), async (t0) => {
    const h = await pair(t0);
    await resume(h); await go(h, before); await h.drop(seen);
    if (!seen) await h.pass(16000); // the card offers Cancel by now
    h.tv.press('BACK'); await go(h, away);
    await h.back(); await go(h, after); await h.pass(3000);
    assert.deepEqual(h.started, [], 'the film the viewer had cancelled started on the TV');
    assert.ok(h.tvHome()); assert.ok(h.macHome(), 'the Mac has let go of it, as after a Cancel it hears');
  });
}

for (const [stage, [before, away, after]] of Object.entries(STAGES)) for (const how of ['Cancel', 'Stop']) {
  test('the next episode, given up with ' + how + ' while the Mac was ' + stage, async (t0) => {
    const h = await pair(t0);
    await nextEpisode(h); await go(h, before); await h.drop(); await go(h, away);
    if (how === 'Stop') h.tv.press('STOP');
    else { await h.pass(16000); assert.equal(h.tv.el('ep-acts').hidden, false); h.tv.press('BACK'); }
    await h.back(); await go(h, after); await h.pass(3000);
    assert.deepEqual(h.started, [E1], 'the episode the viewer had given up started on the TV');
    assert.ok(h.tvHome());
  });
}

test('the next episode, cancelled on black after the old one died', async (t0) => {
  const h = await pair(t0);
  await nextEpisode(h); h.tv.v.error = { code: 4 }; h.tv.v.L.error.forEach((f) => f({}));
  await h.drop(); await h.pass(16000); h.tv.press('BACK');
  await h.back(); await go(h, ['opened', 'ready']); await h.pass(3000);
  assert.ok(!h.started.includes(E2), 'the episode the viewer had cancelled started on the TV');
});

test('closing the TV app and opening it again does not lose the Cancel', async (t0) => {
  const h = await pair(t0);
  await resume(h); await h.opened(); await h.drop(); h.tv.press('BACK'); await h.ready();
  h.reopen(); await h.back(); await h.pass(3000);
  assert.deepEqual(h.started, []);
});

test('asked and cancelled twice while nobody knew the connection was dead: neither plays', async (t0) => {
  const h = await pair(t0);
  await resume(h); await h.opened(); await h.drop(false); await h.ready(); h.tv.press('BACK');
  await resume(h); h.tv.press('BACK');
  await h.back(); await h.pass(3000);
  assert.deepEqual(h.started, []);
});

test('a film sent as a seekable stream is turned away too', async (t0) => {
  const h = await pair(t0, { seekable: true });
  await resume(h); await h.opened(); await h.drop(); h.tv.press('BACK'); await h.ready(); await h.back();
  assert.equal(lastLoad(h).epoch, 'e1'); assert.deepEqual(h.started, []);
});

test('a Mac still opening it stops as soon as it says so', async (t0) => {
  const h = await pair(t0);
  await resume(h); await h.drop(); h.tv.press('BACK'); await h.back(); await h.pass(5000);
  assert.ok(h.macHome(), 'the Mac goes on opening a film nobody wants');
});

test('a request never gets the number of one cancelled before the app was closed', async (t0) => {
  const h = await pair(t0);
  await resume(h); const { req } = h.heard.find((m) => m.type === 'carryon');
  await h.drop(); h.tv.press('BACK'); h.reopen();
  h.tv.run('reqSeq = ' + (req - 1)); // each run of the app starts its numbers anywhere
  await h.back(); await resume(h); await h.opened(); await h.ready(); await h.pass(3000);
  assert.deepEqual(h.started, ['Film.mkv'], 'the film just asked for was taken for the cancelled one');
});

test('only so many are remembered', async (t0) => {
  const h = await pair(t0);
  for (let i = 0; i < 30; i++) { await resume(h); h.tv.press('BACK'); }
  assert.equal(h.tv.run('cancelledAsks().length'), 20);
});

test('a damaged store, or a full one, stops nothing', async (t0) => {
  const h = await pair(t0), store = h.tv.w.localStorage;
  store.setItem('spritz.cancelled', '{'); await resume(h);
  store.setItem = () => { throw new Error('full'); };
  h.tv.press('BACK'); await h.pass(3000); assert.ok(h.tvHome()); assert.ok(h.macHome());
});

test('a film carries the number it was given, or none', () => {
  const load = (req) => P.load('s', { mediaId: 'm', url: 'http://mac/film.m3u8', req });
  assert.equal(load(7).req, 7); assert.equal(P.parse(JSON.stringify(load(7))).ok, true);
  for (const bad of [undefined, null, -1, 1.5, '7']) assert.equal('req' in load(bad), false);
  assert.equal(P.parse(JSON.stringify({ ...load(), req: '7' })).ok, false);
});

// ---- what must keep working

for (const [way, ask] of Object.entries(WAYS)) {
  test(way + ': the film arrives with the number it was asked for by, and plays', async (t0) => {
    const h = await pair(t0);
    await ask(h); const { req } = h.heard.filter((m) => 'req' in m).pop(); h.started.length = 0;
    await h.opened(); await h.ready(); await h.pass(3000);
    assert.equal(h.started.length, 1); assert.equal(h.tvHome(), false);
    assert.ok(Number.isInteger(req)); assert.equal(lastLoad(h).req, req);
  });
}

for (const [stage, [before, away]] of Object.entries(STAGES)) {
  test('asked for again once the TV is back: it plays, whatever is said about the old request (the Mac was ' + stage + ')', async (t0) => {
    const h = await pair(t0);
    await resume(h); await go(h, before); await h.drop(); h.tv.press('BACK'); await go(h, away); await h.back();
    await resume(h); await h.opened(); await h.ready(); await h.pass(30000);
    assert.deepEqual(h.started, ['Film.mkv']); assert.equal(h.tvHome(), false); assert.equal(h.mac.run('engine'), 'receiver');
  });
}

test('a film sent from the Mac afterwards plays', async (t0) => {
  const h = await pair(t0);
  await resume(h); await h.opened(); await h.drop(); h.tv.press('BACK'); await h.ready(); await h.back(); h.started.length = 0;
  h.mac.run('routeSource(' + JSON.stringify(EPISODES[0]) + ')'); await h.opened();
  h.mac.run('playOnReceiver(receiverTargets[0])'); await h.pass(200); await h.ready(); await h.pass(3000);
  assert.deepEqual(h.started, [E1]); assert.equal('req' in lastLoad(h), false);
  assert.equal(h.mac.calls('receiver.play').pop()[1], null, 'no TV asked for it, and nothing says one did');
});

test('the Mac had noticed, and kept the film for itself: it plays on there', async (t0) => {
  const h = await pair(t0);
  await resume(h); await h.drop(); h.macNotices(); h.tv.press('BACK'); await h.opened();
  await h.back(); await h.pass(30000);
  assert.deepEqual(h.started, []); assert.equal(h.macHome(), false, 'someone may be watching it there by now');
});

test('a Cancel the Mac hears is said once, and at once', async (t0) => {
  const h = await pair(t0);
  await resume(h); h.tv.press('BACK'); await h.pass(500); assert.ok(h.macHome());
  await h.pass(30000); assert.equal(h.heard.filter((m) => m.type === 'cancel').length, 1);
});

test('an older Mac app sends films without a number: they play, as they always did', async (t0) => {
  const h = await pair(t0, { onWire: (m) => { if (m.type === 'load') delete m.req; return m; } });
  await resume(h); await h.opened(); await h.drop(); h.tv.press('BACK'); await h.ready(); await h.back();
  assert.deepEqual(h.started, ['Film.mkv']);
});
