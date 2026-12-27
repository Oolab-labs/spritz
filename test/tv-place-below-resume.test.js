'use strict';
// A film with an older place further on, sent to the TV without taking the Mac's "Resume" offer. Measured on the LG
// 2026-12-23: stopped on the TV at 1:52, and the Mac kept 0:01; played on at the Mac to 2:04, and still 0:01. The offer
// holds back every save below the old place until it is answered, and playing on the TV did not count as an answer,
// although the saves on the way had already written over the old place. The whole window runs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macWindow } = require('./helpers/mac-window');

const FILM = '/Film.mkv', LONG = 3000, OLD = 1800, TV = { id: 'lg', name: 'LG', status: 'online' };
const mpv = (m, name, value) => m.emit('player.onEvent', { type: 'property-change', name, value });
const reports = async (m, playback) => { await m.emit('receiver.onEvent', { type: 'targets', targets: [{ ...TV, playback }] }); await m.settle(); };
const plays = (m, currentTime) => reports(m, { mediaId: 'm1', state: 'playing', currentTime, durationSec: LONG });
// The saved place, as the main process keeps it: the last one written.
async function opened() {
  let place = OLD;
  const m = macWindow({ 'history.recents': () => [], 'receiver.list': () => [TV], 'receiver.pending': () => [], 'receiver.command': () => ({ ok: true }),
    'receiver.play': () => ({ ok: true, mediaId: 'm1' }), 'history.get': () => place === null ? null : { pos: place, dur: LONG }, 'history.save': (key, pos) => { place = pos; }, 'history.remove': () => { place = null; } });
  await m.settle(); m.run('routeSource(' + JSON.stringify(FILM) + ')'); await m.settle();
  await m.emit('player.onEvent', { type: 'file-loaded' });
  for (const [name, value] of [['duration', LONG], ['time-pos', 1], ['pause', false]]) await mpv(m, name, value);
  assert.equal(m.el('resume-btn').classList.contains('hidden'), false, 'the offer is up');
  return Object.assign(m, { place: () => place });
}
async function onTv() { const m = await opened(); m.run('playOnReceiver(receiverTargets[0])'); await m.settle(); await plays(m, 2); return m; }

test('stopped on the TV below the older place: the new place is saved', async () => {
  const m = await onTv(); await plays(m, 700); await reports(m, { mediaId: null, state: 'idle' });
  assert.equal(m.place(), 700);
});

test('Return to Mac below the older place: the same', async () => {
  const m = await onTv(); await plays(m, 700); m.run('leaveReceiver(true)'); await m.settle();
  assert.equal(m.place(), 700);
});

test('played on at the Mac afterwards: saved as it goes', async () => {
  const m = await onTv(); await plays(m, 700); await reports(m, { mediaId: null, state: 'idle' });
  await m.tick(6000); await mpv(m, 'pause', false); await mpv(m, 'time-pos', 760);
  assert.equal(m.place(), 760);
});

test('a TV whose clock never got past the start leaves the older place alone, and so does the Mac afterwards', async () => {
  const m = await opened(); await mpv(m, 'time-pos', 20); m.run('playOnReceiver(receiverTargets[0])'); await m.settle();
  await reports(m, { mediaId: 'm1', state: 'loading', currentTime: 0 });
  await m.emit('receiver.onEvent', { type: 'error', error: { receiverId: 'lg', mediaId: 'm1', code: '4', message: 'Format error', fatal: true } }); await m.settle();
  assert.equal(m.run('engine'), 'mpv'); assert.equal(m.place(), OLD);
  await mpv(m, 'pause', false); for (const t of [26, 50, 80]) { await m.tick(6000); await mpv(m, 'time-pos', t); }
  assert.equal(m.place(), OLD, 'the offer was never answered: nothing played on the TV');
});

test('on the Mac, a short look at the start still leaves the older place alone', async () => {
  const m = await opened(); for (const t of [6, 12, 30, 60]) { await m.tick(6000); await mpv(m, 'time-pos', t); }
  m.run('stop()'); await m.settle();
  assert.equal(m.place(), OLD);
});

test('Google Cast, DLNA and AirPlay: back on the Mac after a short cast, the new place is saved', async () => {
  for (const [name, start, clock, stopped] of [['cast', { type: 'started', host: '10.0.0.5' }, 'status', { type: 'stopped' }], ['dlna', { type: 'started', location: 'http://tv/d.xml' }, 'status', { type: 'stopped' }],
    ['airplay', { type: 'external', active: true }, 'time', { type: 'external', active: false }]]) {
    const m = await opened(); await m.emit(name + '.onEvent', start);
    await m.emit(name + '.onEvent', { type: clock, cur: 12, dur: LONG }); await m.emit(name + '.onEvent', stopped);
    await m.emit('player.onEvent', { type: 'file-loaded' }); await mpv(m, 'duration', LONG); await mpv(m, 'pause', false);
    for (const t of [20, 80]) { await m.tick(6000); await mpv(m, 'time-pos', t); }
    assert.equal(m.place(), 80, name);
  }
});

test('Replay after it ran to its end: the offer is over, and the new place is saved', async () => {
  const m = await opened(); await mpv(m, 'time-pos', LONG - 1);
  await m.emit('player.onEvent', { type: 'end-file', reason: 0 }); assert.equal(m.run('st.ended'), true);
  await m.click(m.el('playpause')); assert.equal(m.run('st.ended'), false, 'Replay');
  await m.emit('player.onEvent', { type: 'file-loaded' }); await mpv(m, 'duration', LONG); // mpv let go of it at its end: it is opened again
  for (const t of [10, 300]) { await m.tick(6000); await mpv(m, 'time-pos', t); }
  assert.equal(m.place(), 300);
});

test('Resume taken, then rewound and stopped on the TV within seconds of the last save: the TV\'s place is saved', async () => {
  const m = await opened(); await m.click(m.el('resume-btn')); await mpv(m, 'time-pos', OLD); await m.tick(6000); await mpv(m, 'time-pos', OLD + 1);
  assert.equal(m.place(), OLD + 1);
  m.run('playOnReceiver(receiverTargets[0])'); await m.settle(); await plays(m, OLD + 1);
  await m.tick(1000); await plays(m, 700); await reports(m, { mediaId: null, state: 'idle' });
  assert.equal(m.place(), 700);
  const n = await opened(); await n.click(n.el('resume-btn')); await mpv(n, 'time-pos', OLD); await n.tick(6000); await mpv(n, 'time-pos', OLD + 1);
  n.run('playOnReceiver(receiverTargets[0])'); await n.settle(); await plays(n, OLD + 1); await n.tick(1000); await plays(n, 700);
  n.run('leaveReceiver(true)'); await n.settle();
  assert.equal(n.place(), 700, 'Return to Mac');
});

