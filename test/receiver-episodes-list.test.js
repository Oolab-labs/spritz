'use strict';
// Episode picker during a film (mockup tv-redesign/episodes, screen C; built 2026-12-21 without watched marks).
// Mac side: the list the TV shows (labels from file names), the protocol, and the renderer's list and pick.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const withTvRequest = require('./helpers/tv-request-ctx');
const fs = require('fs'), path = require('path'), vm = require('vm');
const E = require('../src/main/receiver-episodes');
const proto = require('../src/main/receiver-protocol');

const PACK = ['Haunted.Hotel.S02E05.1080p.NF.WEB-DL.DDP5.1.x264.mkv', 'Haunted.Hotel.S02E06.Dante.Crowe.1080p.NF.WEB-DL.mkv',
  'Haunted.Hotel.S02E07.1080p.NF.WEB-DL.mkv'];

test('labels: "Episode N", with the episode title when the file name has one; show and season from the playing file', () => {
  const l = E.listFor(PACK, 1);
  assert.equal(l.show, 'Haunted Hotel');
  assert.equal(l.season, 'Season 2');
  assert.deepEqual(l.items.map(i => i.label), ['Episode 5', 'Episode 6 · Dante Crowe', 'Episode 7']);
  assert.deepEqual(l.items.map(i => i.n), [5, 6, 7]);
  assert.equal(l.now, 1);
});

test('labels: files without episode numbers keep their names; a single file is no list', () => {
  const l = E.listFor(['/m/Holiday Film.mkv', '/m/Another_One.mp4'], 0);
  assert.deepEqual(l.items.map(i => i.label), ['Holiday Film', 'Another One']);
  assert.equal(l.show, '');
  assert.equal(E.listFor(['only.mkv'], 0), null);
  assert.equal(E.listFor([], 0), null);
});

test('a long folder is cut to a window around the playing file, and `now` follows', () => {
  const names = Array.from({ length: 500 }, (_, i) => 'Show.S01E' + String(i + 1).padStart(3, '0') + '.mkv');
  const l = E.listFor(names, 450);
  assert.ok(l.items.length <= E.MAX);
  assert.equal(l.items[l.now].n, 451);
  assert.equal(l.first + l.now, 450, 'first: where the window starts, so a pick maps back to the full list');
});

test('protocol: the list to the TV and a pick back are validated; post-auth only', () => {
  const env = (o) => JSON.stringify(Object.assign({ v: proto.PROTOCOL_VERSION, type: 'episodes', sid: 's' }, o));
  const list = JSON.parse(proto.serialize(proto.episodes('s', { mediaId: 'm', show: 'Show', season: 'Season 2', items: [{ label: 'Episode 1', n: 1 }, { label: 'Episode 2', n: 2 }], playing: 0 })));
  assert.equal(proto.parse(JSON.stringify(list)).ok, true);
  assert.equal(proto.parse(env({ play: 3, mediaId: 'm' })).ok, true);
  assert.equal(proto.parse(env({ play: -1 })).ok, false);
  assert.equal(proto.parse(env({ play: 1.5 })).ok, false);
  assert.equal(proto.parse(env({ items: 'x' })).ok, false);
  assert.equal(proto.parse(env({ items: [{ label: 5 }], now: 0 })).ok, false);
  assert.equal(proto.parse(env({ items: [{ label: 'a' }], now: 4 })).ok, false, 'now must point into the list');
  assert.ok(proto.POST_AUTH_ONLY.includes('episodes'));
});

// The renderer, run as written.
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
function mac(state) {
  const calls = [];
  const ctx = Object.assign({
    SpritzLocalPath: require('../src/renderer/local-path'), PLATFORM: '',
    activeReceiver: { id: 'lg' }, receiverMediaId: 'm1', sourceIntent: 1, receiverAdvanceId: null,
    torrentQueue: [], torrentIdx: -1, playQueue: [], qIndex: -1, detachedQueueSource: null, currentLocalPath: null,
    titleFromSrc: (s) => path.basename(s).replace(/\.[^.]+$/, ''),
    soda: { receiver: { command: (id, cmd, arg) => { calls.push(['tv', id, cmd, arg]); return Promise.resolve({ ok: true }); } },
      fsSiblings: async () => state.siblings || null },
    leaveReceiver: (resume, hold) => { calls.push(['leave', resume, hold]); ctx.activeReceiver = null; },
    selectTorrentFile: (i) => calls.push(['torrent', i]), activateQueueItem: (n) => calls.push(['queue', n]),
    routeSource: (s, q, o) => calls.push(['open', s, q, o]), showSpinner() {}, noteInput() {}
  }, state);
  vm.createContext(withTvRequest(ctx));
  vm.runInContext(source.slice(source.indexOf('// ---- TV episode keys'), source.indexOf('// ---- end TV episode keys')) +
    '\nthis.sendList = sendEpisodeList; this.pick = tvEpisodePick; this.adv = () => receiverAdvanceId; this.target = episodeTarget;', ctx);
  return { ctx, get calls() { return JSON.parse(JSON.stringify(calls)); } };
}
const pack = [{ index: 4, name: PACK[0] }, { index: 7, name: PACK[1] }, { index: 2, name: PACK[2] }];

test('a season pack: the TV is sent the names and the playing one; a pick switches and hands it to the same TV', async () => {
  const m = mac({ torrentQueue: pack, torrentIdx: 1 });
  await m.ctx.sendList({ id: 'lg' }, 'm1');
  assert.deepEqual(m.calls, [['tv', 'lg', 'episodes', { mediaId: 'm1', names: PACK, now: 1 }]]);
  await m.ctx.pick({ receiverId: 'lg', play: 2 });
  assert.deepEqual(m.calls.slice(1), [['leave', false, true], ['torrent', 2]]);
  assert.equal(m.ctx.adv(), 'lg');
});

test('a folder and a queue; the playing one or out of range does nothing; only that TV', async () => {
  const siblings = { dir: '/m', files: ['S01E01.mkv', 'S01E02.mkv', 'S01E03.mkv'], index: 1, next: '/m/S01E03.mkv' };
  const f = mac({ currentLocalPath: '/m/S01E02.mkv', siblings });
  await f.ctx.sendList({ id: 'lg' }, 'm1');
  assert.deepEqual(f.calls[0][3], { mediaId: 'm1', names: siblings.files, now: 1 });
  await f.ctx.pick({ receiverId: 'lg', play: 0 });
  assert.deepEqual(f.calls.slice(-2), [['leave', false, true], ['open', '/m/S01E01.mkv', false, { autoNext: true }]]);
  const q = mac({ playQueue: ['/a/One.mkv', '/a/Two.mkv'], qIndex: 0 });
  await q.ctx.sendList({ id: 'lg' }, 'm1');
  await q.ctx.pick({ receiverId: 'lg', play: 1 });
  assert.deepEqual(q.calls.slice(-1), [['queue', 1]]);
  const same = mac({ torrentQueue: pack, torrentIdx: 1 });
  await same.ctx.pick({ receiverId: 'lg', play: 1 }); await same.ctx.pick({ receiverId: 'lg', play: 9 });
  await same.ctx.pick({ receiverId: 'other', play: 0 });
  assert.deepEqual(same.calls, []);
  const one = mac({ currentLocalPath: '/m/x.mkv', siblings: { dir: '/m', files: ['x.mkv'], index: 0 } });
  await one.ctx.sendList({ id: 'lg' }, 'm1');
  assert.deepEqual(one.calls, [], 'one file: no list, no button');
});

test('the Mac sends the list once the TV holds the film, and relays a pick', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  assert.match(main, /receivers\.on\('episodes-play', \(e\) => send\('receiver-event', \{ type: 'episodes', receiverId: e\.receiverId, play: e\.play, req: e\.req \}\)\);/);
  assert.match(source, /else if \(ev\.type === 'episodes'\) tvEpisodePick\(ev\);/);
  assert.match(source, /else \{ tvRequest\.done\(\); enterReceiver\(r, res\.mediaId\); if \(typeof sendEpisodeList === 'function'\) sendEpisodeList\(r, res\.mediaId\); \}/);
});

// Review 2026-12-21 #6: the playing item removed from the queue (detachedQueueSource) is still what plays. The TV's
// list marked the wrong row, that row couldn't be picked, and CH− said there was nothing before.
test('the playing item removed from the queue: the list and CH+/CH− still walk around it', async () => {
  // [One, Two, Three] playing Two; Two removed: playQueue [One, Three], qIndex 0, Two detached (removeQueueItem).
  const st = { playQueue: ['/a/One.mkv', '/a/Three.mkv'], qIndex: 0, detachedQueueSource: '/a/Two.mkv' };
  const m = mac(st);
  await m.ctx.sendList({ id: 'lg' }, 'm1');
  assert.deepEqual(m.calls[0][3], { mediaId: 'm1', names: ['One.mkv', 'Two.mkv', 'Three.mkv'], now: 1 });
  await m.ctx.pick({ receiverId: 'lg', play: 0 });
  assert.deepEqual(m.calls.slice(-1), [['queue', 0]]);
  const n = mac(st);
  await n.ctx.sendList({ id: 'lg' }, 'm1');
  await n.ctx.pick({ receiverId: 'lg', play: 2 });
  assert.deepEqual(n.calls.slice(-1), [['queue', 1]], 'Three is at 1 in the queue itself');
  const t = mac(st);
  assert.equal((await t.ctx.target('prev')).title, 'One');
  assert.equal((await t.ctx.target('next')).title, 'Three');
  const only = mac({ playQueue: ['/a/One.mkv'], qIndex: -1, detachedQueueSource: '/a/Two.mkv' });
  assert.equal((await only.ctx.target('next')).title, 'One', 'removed while first: the rest still follows');
});

test('a pick made on a list the queue has since changed under is not played; the TV gets the new list', async () => {
  const st = { playQueue: ['/a/One.mkv', '/a/Two.mkv', '/a/Three.mkv'], qIndex: 0 };
  const m = mac(st);
  await m.ctx.sendList({ id: 'lg' }, 'm1');
  m.ctx.playQueue = ['/a/One.mkv', '/a/Three.mkv'];   // Two removed on the Mac after the TV got its list
  await m.ctx.pick({ receiverId: 'lg', play: 2 });
  assert.deepEqual(m.calls.slice(1), [['tv', 'lg', 'episodes', { mediaId: 'm1', names: ['One.mkv', 'Three.mkv'], now: 0 }]]);
});
