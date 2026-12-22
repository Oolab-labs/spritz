'use strict';
// CH+ / CH− change episode from the Spritz TV app (2026-12-21): the Mac side. The TV asks what is next or previous
// (go: false) and then to play it (go: true). The Mac answers with the episode its own Next / Previous buttons would
// reach, in order, and switches the way Up Next does: the next film loads here and is handed to the same TV.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const withTvRequest = require('./helpers/tv-request-ctx');
const fs = require('fs'), path = require('path'), vm = require('vm');
const proto = require('../src/main/receiver-protocol');

const env = (o) => JSON.stringify(Object.assign({ v: proto.PROTOCOL_VERSION, type: 'episode', sid: 's' }, o));
test('protocol: a direction, and a go flag, a name or nothing-there; anything else is refused', () => {
  assert.equal(proto.parse(env({ dir: 'next', go: false })).ok, true);
  assert.equal(proto.parse(env({ dir: 'prev', go: true })).ok, true);
  assert.equal(proto.parse(env({ dir: 'next', title: 'Show · S01E02' })).ok, true);
  assert.equal(proto.parse(env({ dir: 'prev', none: true })).ok, true);
  assert.equal(proto.parse(env({ dir: 'sideways' })).ok, false);
  assert.equal(proto.parse(env({ dir: 'next', go: 'yes' })).ok, false);
  assert.equal(proto.parse(env({ dir: 'next', title: 'x'.repeat(257) })).ok, false);
  assert.equal(proto.parse(env({ dir: 'next', none: 1 })).ok, false);
  assert.ok(proto.POST_AUTH_ONLY.includes('episode'), 'never to a TV that has not proved itself');
  assert.deepEqual(JSON.parse(proto.serialize(proto.episode('s', { dir: 'next', none: true }))).none, true);
});

// The renderer's handler, run as written, with the player and the TV link stubbed.
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
function mac(state) {
  const calls = [];
  const ctx = Object.assign({
    activeReceiver: { id: 'lg' }, sourceIntent: 1, receiverAdvanceId: null,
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
    '\nthis.tvEpisode = tvEpisode; this.adv = () => receiverAdvanceId;', ctx);
  // Objects made inside the VM have its prototypes: compare them as plain data.
  return { ctx, get calls() { return JSON.parse(JSON.stringify(calls)); } };
}
const pack = [{ index: 4, name: 'Show.S02E06.mkv' }, { index: 7, name: 'Show.S02E07.mkv' }, { index: 2, name: 'Show.S02E08.mkv' }];

test('a season pack: the TV is told the next name, and a second press switches and hands it to the same TV', async () => {
  const m = mac({ torrentQueue: pack, torrentIdx: 1 });
  await m.ctx.tvEpisode({ receiverId: 'lg', dir: 'next', go: false });
  assert.deepEqual(m.calls, [['tv', 'lg', 'episode', { dir: 'next', title: 'Show.S02E08' }]]);
  await m.ctx.tvEpisode({ receiverId: 'lg', dir: 'next', go: true });
  assert.deepEqual(m.calls.slice(1), [['leave', false, true], ['torrent', 2]], 'the TV keeps its card; the Mac switches');
  assert.equal(m.ctx.adv(), 'lg', 'once loaded here, the next film goes to that TV (continueOnReceiver)');
});

test('previous, and nothing before the first or after the last', async () => {
  const m = mac({ torrentQueue: pack, torrentIdx: 1 });
  await m.ctx.tvEpisode({ receiverId: 'lg', dir: 'prev', go: false });
  assert.deepEqual(m.calls[0][3], { dir: 'prev', title: 'Show.S02E06' });
  const first = mac({ torrentQueue: pack, torrentIdx: 0 });
  await first.ctx.tvEpisode({ receiverId: 'lg', dir: 'prev', go: true });
  assert.deepEqual(first.calls, [['tv', 'lg', 'episode', { dir: 'prev', none: true }]], 'nothing played');
  const single = mac({ currentLocalPath: null });
  await single.ctx.tvEpisode({ receiverId: 'lg', dir: 'next', go: false });
  assert.deepEqual(single.calls[0][3], { dir: 'next', none: true });
});

test('a folder: the next and previous the main process names, opened so the hand-off to the TV survives', async () => {
  const siblings = { dir: '/m', files: ['Show.S01E01.mkv', 'Show.S01E02.mkv', 'Show.S01E03.mkv'], index: 1, next: '/m/Show.S01E03.mkv', prev: '/m/Show.S01E01.mkv' };
  const m = mac({ currentLocalPath: '/m/Show.S01E02.mkv', siblings });
  await m.ctx.tvEpisode({ receiverId: 'lg', dir: 'prev', go: false });
  assert.deepEqual(m.calls[0][3], { dir: 'prev', title: 'Show.S01E01' });
  await m.ctx.tvEpisode({ receiverId: 'lg', dir: 'next', go: true });
  assert.deepEqual(m.calls.slice(1), [['leave', false, true], ['open', '/m/Show.S01E03.mkv', false, { autoNext: true }]]);
});

test('a queue walks in order, ignoring shuffle and repeat', async () => {
  const m = mac({ playQueue: ['/a/One.mkv', '/a/Two.mkv'], qIndex: 0, settings: { shuffle: true, repeat: 'one' } });
  await m.ctx.tvEpisode({ receiverId: 'lg', dir: 'next', go: true });
  assert.deepEqual(m.calls.slice(-1), [['queue', 1]]);
});

test('only for the film this Mac is playing on that TV', async () => {
  const other = mac({ torrentQueue: pack, torrentIdx: 1 });
  await other.ctx.tvEpisode({ receiverId: 'another-tv', dir: 'next', go: true });
  const idle = mac({ torrentQueue: pack, torrentIdx: 1, activeReceiver: null });
  await idle.ctx.tvEpisode({ receiverId: 'lg', dir: 'next', go: true });
  assert.deepEqual(other.calls.concat(idle.calls), []);
});

test('the Mac relays the TV\'s question to the window', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  assert.match(main, /receivers\.on\('episode', \(e\) => send\('receiver-event', \{ type: 'episode', receiverId: e\.receiverId, dir: e\.dir, go: e\.go, req: e\.req \}\)\);/);
  assert.match(source, /else if \(ev\.type === 'episode'\) tvEpisode\(ev\);/);
});
