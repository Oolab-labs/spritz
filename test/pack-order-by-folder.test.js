'use strict';
// A season pack with one folder per season. The files were put in order by name alone, so two folders that both hold
// "01.mkv", "02.mkv" came out 01, 01, 02, 02: after the first episode of season 1 came the first of season 2. That
// order decides Next, Up next, the TV's CH+ and its Episodes list. A file's folder now comes first, then its name.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macWindow } = require('./helpers/mac-window');
const order = require('../src/renderer/pack-order');

const f = (path) => ({ name: path.split('/').pop(), path });
const sorted = (paths) => paths.map(f).sort(order.compare).map((x) => x.path);

test('the folder comes first, then the name, both counted as a person counts', () => {
  assert.deepEqual(sorted(['Show/Season 2/02.mkv', 'Show/Season 10/01.mkv', 'Show/Season 1/02.mkv', 'Show/Season 2/01.mkv', 'Show/Season 1/01.mkv', 'Show/Season 1/10.mkv']),
    ['Show/Season 1/01.mkv', 'Show/Season 1/02.mkv', 'Show/Season 1/10.mkv', 'Show/Season 2/01.mkv', 'Show/Season 2/02.mkv', 'Show/Season 10/01.mkv']);
});
test('files beside the folders come before what is inside them; capitals and accents make no difference', () => {
  assert.deepEqual(sorted(['Show/Specials/b.mkv', 'Show/zz.mkv', 'Show/season 1/a.mkv', 'Show/Season 1/B.mkv', 'Show/Aa.mkv']),
    ['Show/Aa.mkv', 'Show/zz.mkv', 'Show/season 1/a.mkv', 'Show/Season 1/B.mkv', 'Show/Specials/b.mkv']);
});
test('a pack with no folders, or a list that knows only names, is in name order as before', () => {
  assert.deepEqual(sorted(['Show.S01E10.mkv', 'Show.S01E02.mkv', 'Show.S01E01.mkv']), ['Show.S01E01.mkv', 'Show.S01E02.mkv', 'Show.S01E10.mkv']);
  assert.deepEqual([{ name: 'b.mkv' }, { name: 'a.mkv' }, { name: 'A2.mkv' }].sort(order.compare).map((x) => x.name), ['a.mkv', 'A2.mkv', 'b.mkv']);
  assert.equal(order.compare({ name: 'x.mkv' }, { name: 'x.mkv' }), 0);
});

// The whole window: what the list shows, and what plays next.
const PACK = ['Show/Season 2/01.mkv', 'Show/Season 1/02.mkv', 'Show/Season 2/02.mkv', 'Show/Season 1/01.mkv'];
async function pack() {
  const m = macWindow({ 'history.recents': () => [], 'receiver.list': () => [], 'receiver.pending': () => [] });
  await m.settle(); m.run("routeSource('magnet:?xt=urn:btih:abc&dn=Show')"); await m.settle();
  await m.emit('torrent.onMetadata', { files: PACK.map((path, index) => ({ index, name: path.split('/').pop(), path, length: 1e9, playable: true })) });
  return m;
}
test('the file list and the playlist run season 1 then season 2', async () => {
  const m = await pack();
  assert.deepEqual(m.run('torrentQueue.map((t) => t.index)'), [3, 1, 0, 2]);
});
test('after the last episode of season 1 comes the first of season 2', async () => {
  const m = await pack(); m.run('selectTorrentFile(1)'); await m.settle();
  assert.equal(m.run('torrentQueue[torrentIdx + 1].index'), 0);
  assert.deepEqual(m.calls('torrent.selectFile').pop(), [1, 0], 'and that is the one fetched ahead');
});
