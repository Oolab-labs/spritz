'use strict';
// Stop on the TV, and Return to Mac, save the exact place. Measured on the LG 2026-12-23: skipped to 1:50, stopped 3.5 s
// later, and the saved place was still 0:20, the last of the saves made at most every 5 s. A place that early is not
// offered, so the film was missing from the TV's Continue watching row.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macWindow } = require('./helpers/mac-window');

const FILM = '/Film.mkv', TV = { id: 'lg', name: 'LG', status: 'online' };
async function onTv() {
  const m = macWindow({ 'history.recents': () => [], 'receiver.list': () => [TV], 'receiver.pending': () => [],
    'receiver.command': () => ({ ok: true }), 'receiver.play': () => ({ ok: true, mediaId: 'm1' }) });
  await m.settle(); m.run('routeSource(' + JSON.stringify(FILM) + ')'); await m.settle();
  await m.emit('player.onEvent', { type: 'file-loaded' });
  for (const [name, value] of [['duration', 3000], ['time-pos', 20], ['pause', false]]) await m.emit('player.onEvent', { type: 'property-change', name, value });
  m.run('playOnReceiver(receiverTargets[0])'); await m.settle();
  await reports(m, { mediaId: 'm1', state: 'playing', currentTime: 20, durationSec: 3000 });
  return m;
}
const reports = async (m, playback) => { await m.emit('receiver.onEvent', { type: 'targets', targets: [{ ...TV, playback }] }); await m.settle(); };
const saved = (m) => m.calls('history.save').map(([src, pos, dur]) => [src, pos, dur]);

test('stopped on the TV just after a skip: the place it was left at is saved', async () => {
  const m = await onTv(); await reports(m, { mediaId: 'm1', state: 'playing', currentTime: 1500, durationSec: 3000 }); m.forget();
  await reports(m, { mediaId: null, state: 'idle' });
  assert.deepEqual(saved(m), [[FILM, 1500, 3000]]);
});

test('Return to Mac just after a skip: the same', async () => {
  const m = await onTv(); await reports(m, { mediaId: 'm1', state: 'playing', currentTime: 1500, durationSec: 3000 }); m.forget();
  m.run('leaveReceiver(true)'); await m.settle();
  assert.deepEqual(saved(m), [[FILM, 1500, 3000]]);
});

test('a film that ran to its end on the TV gets no place', async () => {
  const m = await onTv(); await reports(m, { mediaId: 'm1', state: 'playing', currentTime: 2999, durationSec: 3000 }); m.forget();
  await reports(m, { mediaId: 'm1', state: 'ended', currentTime: 3000, durationSec: 3000 }); await reports(m, { mediaId: null, state: 'idle' });
  assert.deepEqual(saved(m), []);
});
