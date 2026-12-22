'use strict';
// Changing the audio gives the film on the TV a new id, and the TV shows its Episodes button only for the film its list
// came with. The Mac never sent the list again, so the button went and the icons beside it moved (LG, 2026-12-23).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macWindow } = require('./helpers/mac-window');

const E1 = '/Show/Show.S01E01.mkv', FOLDER = ['Show.S01E01.mkv', 'Show.S01E02.mkv', 'Show.S01E03.mkv'];
async function onTv(files = FOLDER) {
  const m = macWindow({
    'history.recents': () => [], 'receiver.list': () => [{ id: 'lg', name: 'LG', status: 'online' }], 'receiver.pending': () => [],
    'receiver.command': () => ({ ok: true }), 'receiver.play': () => ({ ok: true, mediaId: 'm1' }),
    'fsSiblings': () => ({ dir: '/Show', files, index: 0, next: files[1] || null })
  });
  await m.settle(); m.run('routeSource(' + JSON.stringify(E1) + ')'); await m.settle();
  await m.emit('player.onEvent', { type: 'file-loaded' });
  for (const [name, value] of [['duration', 3000], ['time-pos', 60], ['pause', false]]) await m.emit('player.onEvent', { type: 'property-change', name, value });
  m.run('playOnReceiver(receiverTargets[0])'); await m.settle();
  return m;
}
const lists = (m) => m.calls('receiver.command').filter(([, what]) => what === 'episodes').map(([id, , a]) => ({ id, ...a }));
const newId = (m, from, to) => m.emit('receiver.onEvent', { type: 'track-load', receiverId: 'lg', previousMediaId: from, mediaId: to });

test('after a change of audio the TV gets its episodes again, for the film as it is named now', async () => {
  const m = await onTv();
  assert.deepEqual(lists(m), [{ id: 'lg', mediaId: 'm1', names: FOLDER, now: 0 }]); m.forget();
  await newId(m, 'm1', 'm1b'); await m.settle();
  assert.deepEqual(lists(m), [{ id: 'lg', mediaId: 'm1b', names: FOLDER, now: 0 }]);
});

test('and once more when the new audio fails and the film goes back to its old name', async () => {
  const m = await onTv(); await newId(m, 'm1', 'm1b'); await m.settle(); m.forget();
  await newId(m, 'm1b', 'm1'); await m.settle();
  assert.deepEqual(lists(m).map((l) => l.mediaId), ['m1']);
});

test('nothing is sent for a film with no other episodes, or for one this TV no longer holds', async () => {
  const alone = await onTv(['Show.S01E01.mkv']); await newId(alone, 'm1', 'm1b'); await alone.settle();
  assert.deepEqual(lists(alone), []);
  const other = await onTv(); other.forget(); await newId(other, 'm0', 'm0b'); await other.settle();
  assert.deepEqual(lists(other), []);
});
