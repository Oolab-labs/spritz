'use strict';
// Every request from the TV ends in the film or an answer (scope 2026-12-21). The Mac used to refuse or fail on its own
// screen only, and the TV said "Starting…" until a timer ran out. And a TV asking for the show this Mac is playing now
// gets it, instead of a refusal.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const proto = require('../src/main/receiver-protocol');
const { mac, settle, FILM } = require('./helpers/renderer-mac');
const SAVED = { pos: 466, dur: 1540 };
const E4 = '/tv/Haunted.Hotel.S02E04.1080p.mkv', E5 = '/tv/Haunted.Hotel.S02E05.1080p.mkv';
const last = (m) => { const a = m.answers[m.answers.length - 1]; return a && [a.to, a.request, a.state, a.reason || a.stage]; };
async function playing(key) { const m = mac(SAVED); m.vars.routeSource(key); m.loaded(); await settle(); assert.equal(m.vars.st.paused, false); return m; }

test('a Mac playing another film refuses, and the TV is told why', async () => {
  const m = await playing('/films/Other.mkv');
  m.tv(true); await settle();
  assert.deepEqual(last(m), ['lg', 'carryon', 'refused', 'playing']);
  assert.deepEqual(m.plays, []); assert.equal(m.loads.length, 1);
});

test('a Mac casting elsewhere refuses, even for the same film', async () => {
  const m = await playing(FILM); m.vars.engine = 'airplay';
  m.tv(true); await settle();
  assert.deepEqual(last(m), ['lg', 'carryon', 'refused', 'casting']);
  assert.deepEqual(m.plays, []);
});

test('the film this Mac is playing moves to the TV from where it is', async () => {
  const m = await playing(FILM); m.vars.st.currentTime = 900;
  m.tv(true); await settle();
  assert.deepEqual(m.plays, [{ id: 'lg', start: 900, loaded: true }]);
});

test('another episode of the show this Mac is playing takes over', async () => {
  const m = await playing(E5);
  m.tv(true, E4, 'Haunted Hotel · S02E04'); await settle();
  assert.deepEqual(last(m), ['lg', 'carryon', 'working', 'opening']);
  assert.equal(m.loads[1], E4);
  m.loaded(); await settle();
  assert.deepEqual(m.plays, [{ id: 'lg', start: 466, loaded: true }]);
});

test('a waiting request hears it is being worked on, then nothing once the film is sent', async () => {
  const m = mac(SAVED);
  m.tv(true); m.loaded(); await settle();
  assert.deepEqual(m.answers.map((a) => a.stage), ['opening', 'preparing']);
  m.vars.stop();
  assert.equal(m.answers.length, 2, 'a later Stop is not a failure of that request');
});

const ENDS = {
  'the film fails to open': [(m) => m.vars.dispatch({ type: 'end-file', reason: 4 }), 'open'],
  'the download fails': [(m) => { m.vars.torrentActive = true; m.vars.torrentFailed({ message: 'No peers' }); }, 'download'],
  'Stop on the Mac': [(m) => m.vars.stop(), 'stopped'],
  'another film is opened on the Mac': [(m) => m.vars.routeSource('/films/Other.mkv'), 'replaced'],
  'the stream cannot be prepared': [(m) => { m.vars.playFails = true; m.loaded(); }, 'prepare']
};
for (const [name, [end, reason]] of Object.entries(ENDS)) {
  test('a request that ends because ' + name + ' is answered once', async () => {
    const m = mac(SAVED);
    m.tv(true); await settle(); end(m); await settle();
    const failed = m.answers.filter((a) => a.state === 'failed');
    assert.deepEqual(failed.map((a) => [a.to, a.request, a.reason]), [['lg', 'carryon', reason]]);
  });
}

test('Stop on the TV itself needs no answer', async () => {
  const m = mac(SAVED);
  m.tv(true); m.vars.receiverStopped('lg'); m.loaded(); await settle();
  assert.deepEqual(m.answers.filter((a) => a.state !== 'working'), []);
  assert.deepEqual(m.plays, []);
});

test('CH+ and Up next: a next episode that fails to open is answered too', async () => {
  for (const [request, ask] of [
    ['episode', (m) => { m.vars.activeReceiver = { id: 'lg' }; m.vars.episodeTarget = async () => ({ title: 'E5', go: () => m.vars.routeSource(E5, false, { autoNext: true }) }); return m.vars.tvEpisode({ receiverId: 'lg', dir: 'next', go: true }); }],
    ['upnext', (m) => { m.vars.upNext = { t: 1 }; m.vars.tvUpNext = 'lg'; m.vars.acceptUpNext = () => { m.vars.receiverAdvanceId = 'lg'; m.vars.routeSource(E5, false, { autoNext: true }); }; m.vars.tvUpNextChoice({ receiverId: 'lg', choice: 'play' }); }]
  ]) {
    const m = mac(SAVED);
    await ask(m); m.vars.dispatch({ type: 'end-file', reason: 4 }); await settle();
    assert.deepEqual(last(m), ['lg', request, 'failed', 'open'], request);
  }
});

test('a pick from a list that has changed since is refused, not dropped', async () => {
  const m = mac(SAVED);
  Object.assign(m.vars, { activeReceiver: { id: 'lg' }, episodesSent: { receiverId: 'lg', mediaId: 'm', names: ['a', 'b'] }, episodeList: async () => ({ names: ['b', 'c'], now: 0, go() {} }), sendEpisodeList() {} });
  await m.vars.tvEpisodePick({ receiverId: 'lg', play: 1 });
  assert.deepEqual(last(m), ['lg', 'episodes', 'refused', 'changed']);
});

test('same show: by name before the episode number, never by a missing one', () => {
  const { sameShow } = require('../src/renderer/tv-request');
  assert.ok(sameShow('Haunted.Hotel.S02E05.1080p.NF', 'Haunted Hotel · S02E04'));
  assert.ok(sameShow('haunted_hotel - s01e01', 'Haunted.Hotel.S02E04'));
  assert.ok(!sameShow('Raising.The.Cannons.S01E02', 'Haunted Hotel · S01E02'));
  assert.ok(!sameShow('S01E01', 'S01E02'), 'no name to compare');
  assert.ok(!sameShow('Holiday Film', 'Holiday Film 2'));
});

test('protocol: a known request, state and reason only, and never to an unpaired TV', () => {
  const env = (o) => JSON.stringify(Object.assign({ v: proto.PROTOCOL_VERSION, type: 'answer', sid: 's' }, o));
  assert.ok(proto.parse(env({ request: 'carryon', state: 'refused', reason: 'playing' })).ok);
  assert.ok(proto.parse(proto.serialize(proto.answer('s', { request: 'episode', state: 'working', stage: 'opening' }))).ok);
  assert.ok(!proto.parse(env({ request: 'x', state: 'refused', reason: 'playing' })).ok);
  assert.ok(!proto.parse(env({ request: 'carryon', state: 'refused', reason: '/Users/me/F.mkv' })).ok);
  assert.ok(!proto.parse(env({ request: 'carryon', state: 'maybe' })).ok);
  assert.ok(proto.POST_AUTH_ONLY.includes('answer'));
});
