'use strict';
// An episode that was already begun, reached from the TV: CH+ and CH−, the Episodes list, Next episode and Up next. Measured
// on the LG 2026-12-23: it started at 0:00, and the TV's first save wrote over its old place. The Mac put its "Resume" offer up in its own
// window, where nobody watching the TV sees it. A film on its way to a Spritz TV now starts where it was left, as a
// Continue watching card does. The whole window runs; the test is mpv, the main process, the TV and the viewer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macWindow } = require('./helpers/mac-window');

const LONG = 3000, PLACE = 1200, TV = { id: 'lg', name: 'LG', status: 'online' };
const E1 = '/Show/Show.S01E01.mkv', E2 = '/Show/Show.S01E02.mkv', FOLDER = [E1, E2];
const mpv = (m, name, value) => m.emit('player.onEvent', { type: 'property-change', name, value });
async function loaded(m) { await m.settle(); await m.emit('player.onEvent', { type: 'file-loaded' }); await mpv(m, 'duration', LONG); await mpv(m, 'time-pos', 0); await mpv(m, 'pause', false); }
const asks = (m, ev) => m.emit('receiver.onEvent', { receiverId: 'lg', ...ev });
const reports = (m, playback) => m.emit('receiver.onEvent', { type: 'targets', targets: [{ ...TV, playback }] });

// The first episode plays on the TV; the second has `entry` as its saved place. places: what is saved, last write wins.
async function onTv(entry, over) {
  const places = { [E2]: entry }; let film = 0;
  const m = macWindow(Object.assign({ 'history.recents': () => [], 'receiver.list': () => [TV], 'receiver.pending': () => [], 'receiver.command': () => ({ ok: true }),
    'receiver.play': () => ({ ok: true, mediaId: 'm' + (++film) }), 'history.get': (k) => places[k] || null, 'history.save': (k, pos, dur) => { places[k] = { pos, dur }; },
    'fsSiblings': (p) => { const i = FOLDER.indexOf(p); return { dir: '/Show', files: FOLDER.map((f) => f.slice(6)), index: i, next: FOLDER[i + 1] || null }; } }, over));
  await m.settle(); m.run('routeSource(' + JSON.stringify(E1) + ')'); await loaded(m);
  m.run('playOnReceiver(receiverTargets[0])'); await m.settle(); await reports(m, { mediaId: 'm1', state: 'playing', currentTime: 700, durationSec: LONG });
  m.forget(); return Object.assign(m, { places });
}
const starts = (m) => m.calls('receiver.play').map(([id, opts]) => [id, opts && Number.isFinite(opts.startSec) ? opts.startSec : 'where mpv is']);
const offered = (m) => !m.el('resume-btn').classList.contains('hidden');

test('CH+ to an episode already begun: the TV starts it where it was left', async () => {
  const m = await onTv({ pos: PLACE, dur: LONG }); await asks(m, { type: 'episode', dir: 'next', go: true, req: 1 }); await loaded(m);
  assert.equal(m.run('currentKey'), E2);
  assert.deepEqual(starts(m), [['lg', PLACE]]);
  assert.deepEqual(m.calls('player.seek'), [[PLACE]], 'the Mac is at the same place, for Return to Mac');
  assert.equal(offered(m), false, 'no offer on a screen nobody is watching');
  assert.equal(m.run('resumeFloor'), 0, 'and nothing holds back the saves to come');
});

test('its old place is kept until the TV plays, and Return to Mac before that comes back to it', async () => {
  const m = await onTv({ pos: PLACE, dur: LONG }); await asks(m, { type: 'episode', dir: 'next', go: true, req: 1 }); await loaded(m);
  assert.equal(m.places[E2].pos, PLACE);
  m.forget(); m.run('leaveReceiver(true)'); await m.settle(); // before the TV has said anything of it
  assert.equal(m.places[E2].pos, PLACE); assert.deepEqual(m.calls('player.seek'), [[PLACE]], 'the Mac goes back to the place, not to the episode before\'s time');
});

test('an episode shorter or longer than the one before: its own length decides what "near the end" is', async () => {
  const m = await onTv({ pos: 2000, dur: LONG }); await reports(m, { mediaId: 'm1', state: 'playing', currentTime: 700, durationSec: 1320 }); m.forget(); // the first episode is 22 minutes; the next one, left at 33:20, is 50
  await asks(m, { type: 'episode', dir: 'next', go: true, req: 1 });
  await m.settle(); await m.emit('player.onEvent', { type: 'file-loaded' }); await m.settle(); // mpv's length for it comes after the place is read
  assert.deepEqual(starts(m), [['lg', 2000]]);
});

test('Up next to an episode already begun: the same', async () => {
  const m = await onTv({ pos: PLACE, dur: LONG });
  await reports(m, { mediaId: 'm1', state: 'ended', currentTime: LONG, durationSec: LONG }); await m.tick(20000); await loaded(m);
  assert.equal(m.run('currentKey'), E2); assert.deepEqual(starts(m), [['lg', PLACE]]);
});

test('picked in the Episodes list: the same', async () => {
  const m = await onTv({ pos: PLACE, dur: LONG }); await asks(m, { type: 'episodes', play: 1, req: 1 }); await loaded(m);
  assert.equal(m.run('currentKey'), E2); assert.deepEqual(starts(m), [['lg', PLACE]]);
});

test('Next episode, once the credits roll: the same', async () => {
  const m = await onTv({ pos: PLACE, dur: LONG }, { 'credits.at': () => 2800 });
  await reports(m, { mediaId: 'm1', state: 'playing', currentTime: 2850, durationSec: LONG });
  await asks(m, { type: 'upnext', choice: 'play', mediaId: 'm1', req: 1 }); await loaded(m);
  assert.equal(m.run('currentKey'), E2); assert.deepEqual(starts(m), [['lg', PLACE]]);
});

test('another episode of a season pack: its own place', async () => {
  const MAGNET = 'magnet:?xt=urn:btih:abc&dn=Show', m = await onTv(null);
  m.run('routeSource(' + JSON.stringify(MAGNET) + ')'); await m.settle();
  await m.emit('torrent.onMetadata', { files: [4, 9].map((i) => ({ index: i, name: 'Show.S02E0' + (i === 4 ? 1 : 2) + '.mkv', length: 1e9, playable: true })) });
  m.run('selectTorrentFile(4)'); await m.emit('torrent.onReady', { url: 'http://127.0.0.1:1/4' }); await loaded(m);
  m.run('playOnReceiver(receiverTargets[0])'); await m.settle(); await reports(m, { mediaId: 'm2', state: 'playing', currentTime: 700, durationSec: LONG });
  m.places[m.run('SpritzEpisodeKey.make(' + JSON.stringify(MAGNET) + ', 9)')] = { pos: PLACE, dur: LONG }; m.forget();
  await asks(m, { type: 'episode', dir: 'next', go: true, req: 1 }); await m.emit('torrent.onReady', { url: 'http://127.0.0.1:1/9' }); await loaded(m);
  assert.match(m.run('currentKey'), /9$/); assert.deepEqual(starts(m), [['lg', PLACE]]);
});

test('one that is over, or barely begun, starts from the beginning', async () => {
  for (const entry of [{ pos: 2800, dur: LONG, finished: 'known' }, { pos: 2750, dur: LONG, finished: 'guess' }, { pos: LONG - 5, dur: LONG }, { pos: 12, dur: LONG }, null]) {
    const m = await onTv(entry); await asks(m, { type: 'episode', dir: 'next', go: true, req: 1 }); await loaded(m);
    assert.deepEqual([starts(m), m.calls('player.seek')], [[['lg', 'where mpv is']], []], JSON.stringify(entry));
  }
});

test('Resume chosen on the TV for an episode still opening here goes into guessed credits, as a card does', async () => {
  const m = await onTv({ pos: 2750, dur: LONG, finished: 'guess' }); m.run('stop()'); await m.settle();
  m.run('routeSource(' + JSON.stringify(E2) + ')'); await m.settle(); m.forget();
  m.run('receiverAdvanceId = "lg"; pendingResume = currentKey'); // what carryOnFromTv leaves for a film still opening
  await loaded(m);
  assert.deepEqual([starts(m), m.calls('player.seek')], [[['lg', 2750]], [[2750]]]);
});

test('opened on the Mac, with no TV waiting: the offer, as before', async () => {
  const m = await onTv({ pos: PLACE, dur: LONG }); m.run('stop()'); await m.settle(); m.forget();
  m.run('routeSource(' + JSON.stringify(E2) + ')'); await loaded(m);
  assert.equal(offered(m), true); assert.deepEqual([starts(m), m.calls('player.seek')], [[], []]);
});

test('stopped on the TV while the episode was opening: it stays here, with the offer', async () => {
  const m = await onTv({ pos: PLACE, dur: LONG }); await asks(m, { type: 'episode', dir: 'next', go: true, req: 1 });
  m.run('receiverAdvanceId = STOPPED_ON_TV'); await loaded(m);
  assert.deepEqual(starts(m), []); assert.equal(offered(m), true);
});
