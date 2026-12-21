'use strict';
// Episodes from the Ready screen, Mac side: the list goes with the offer, and a picked row becomes that file's key.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const ready = require('../src/main/receiver-ready-episodes');

const FILES = ['Show.S01E01.mkv', 'Show.S01E02.Pilot.mkv', 'Show.S01E03.mkv'];
const sib = async (p) => (p === '/m/Show.S01E02.Pilot.mkv' ? { dir: '/m', files: FILES, index: 1 } : null);

test('a local file in a folder: the offer carries the labelled list, on that file', async () => {
  const l = await ready.listForKey('/m/Show.S01E02.Pilot.mkv', sib);
  assert.equal(l.show, 'Show');
  assert.equal(l.now, 1);
  assert.deepEqual(l.items.map((i) => i.label), ['Episode 1', 'Episode 2 · Pilot', 'Episode 3']);
  assert.equal('first' in l, false, 'the window offset stays on the Mac');
});

test('a picked row is the key of that file; out of range, a lone file or a torrent is nothing', async () => {
  assert.equal(await ready.keyForRow('/m/Show.S01E02.Pilot.mkv', 2, sib), '/m/Show.S01E03.mkv');
  assert.equal(await ready.keyForRow('/m/Show.S01E02.Pilot.mkv', 7, sib), null);
  assert.equal(await ready.listForKey('/m/other.mkv', sib), null);
  assert.equal(await ready.listForKey('magnet:?xt=urn:btih:abc#3', sib), null);
});

// Torrent season packs (2026-12-21): the window notes the pack's files with the TV's last film (it alone knows
// them), so the Ready screen's list works after the torrent has stopped.
const store = require('../src/main/receiver-last');
const KEY = require('../src/renderer/episode-key');
const MAG = 'magnet:?xt=urn:btih:' + 'a'.repeat(40);
const PACK = [{ name: 'Show.S01E01.mkv', index: 4 }, { name: 'Show.S01E02.Pilot.mkv', index: 2 }, { name: 'Show.S01E03.mkv', index: 7 }];

test('a torrent pack: the list comes from the noted files, on the stopped file', async () => {
  const l = await ready.listForKey(KEY.make(MAG, 2), sib, PACK);
  assert.deepEqual(l.items.map((i) => i.label), ['Episode 1', 'Episode 2 · Pilot', 'Episode 3']);
  assert.equal(l.now, 1);
  assert.equal(await ready.listForKey(KEY.make(MAG, 9), sib, PACK), null, 'a file not in the pack');
  assert.equal(await ready.listForKey(KEY.make(MAG, 2), sib, null), null, 'no pack noted');
});

test('a torrent pack: a picked row is that file of the same torrent, with its name', async () => {
  assert.deepEqual(await ready.pickRow(KEY.make(MAG, 2), 2, sib, PACK), { key: KEY.make(MAG, 7), title: 'Show.S01E03.mkv' });
  assert.equal(await ready.pickRow(KEY.make(MAG, 2), 3, sib, PACK), null);
  assert.deepEqual(await ready.pickRow('/m/Show.S01E02.Pilot.mkv', 0, sib, null), { key: '/m/Show.S01E01.mkv', title: 'Show.S01E01.mkv' });
});

test('the store keeps a valid pack with the TV last film, and drops a bad one', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'last-')), 'last.json');
  const s = store.createStore(f);
  s.note('lg-1', KEY.make(MAG, 2), 'Show S01E02', 1, null, PACK);
  assert.deepEqual(s.get('lg-1').pack, PACK);
  assert.deepEqual(store.createStore(f).get('lg-1').pack, PACK, 'survives a restart');
  s.note('lg-1', KEY.make(MAG, 2), 'Show S01E02', 2, null, [{ name: 5, index: 'x' }]);
  assert.equal('pack' in s.get('lg-1'), false);
  s.note('lg-1', KEY.make(MAG, 2), 'Show S01E02', 3, null, Array.from({ length: 501 }, (_, i) => ({ name: 'E' + i, index: i })));
  assert.equal('pack' in s.get('lg-1'), false, 'too long');
});

test('window: a torrent pack being cast is noted as its files; a single file or a folder is not', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../src/renderer/renderer.js'), 'utf8');
  const a = src.indexOf('function tvPackFiles('), b = src.indexOf('\n}\n', a);
  assert.ok(a > 0, 'tvPackFiles');
  const vm = require('vm'), ctx = { torrentQueue: [{ name: 'a.mkv', index: 4, length: 9 }, { name: 'b.mkv', index: 2 }], torrentIdx: 0, torrentBase: MAG };
  vm.createContext(ctx); vm.runInContext(src.slice(a, b + 2), ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.tvPackFiles())), [{ name: 'a.mkv', index: 4 }, { name: 'b.mkv', index: 2 }]);
  ctx.torrentQueue = [{ name: 'a.mkv', index: 0 }]; assert.equal(ctx.tvPackFiles(), null);
  ctx.torrentQueue = []; ctx.torrentBase = null; assert.equal(ctx.tvPackFiles(), null);
  assert.match(src, /soda\.receiver\.noteLast\(target\.id, currentKey, currentTitle, tvNextEpisode\(\), tvPackFiles\(\)\)/);
});

// Review 2026-12-21 #3: a pick was resolved against the folder at pick time, so a file deleted or added after the
// list was shown made OK play a different episode. The offer now keeps the rows it showed; the pick maps to those.
test('a pick plays the row that was shown, even after the folder changed', async () => {
  let files = ['Show.S01E01.mkv', 'Show.S01E02.Pilot.mkv', 'Show.S01E03.mkv', 'Show.S01E04.mkv'];
  const sib = async (p) => ({ dir: '/m', files: files.slice(), index: files.indexOf(path.basename(p)) });
  const o = await ready.offerFor('/m/Show.S01E02.Pilot.mkv', sib);
  assert.equal(o.list.items.length, 4);
  files = files.slice(1);                      // E01 deleted after the TV showed the list
  assert.deepEqual(ready.pickOffered(o, '/m/Show.S01E02.Pilot.mkv', 2), { key: '/m/Show.S01E03.mkv', title: 'Show.S01E03.mkv' });
  assert.equal(ready.pickOffered(o, '/m/Other.mkv', 2), null, 'an offer for another film is not used');
  assert.equal(ready.pickOffered(o, '/m/Show.S01E02.Pilot.mkv', 4), null);
  assert.equal(ready.pickOffered(o, '/m/Show.S01E02.Pilot.mkv', 1.5), null);
  assert.equal(ready.pickOffered(null, '/m/Show.S01E02.Pilot.mkv', 0), null);
});
test('main keeps what each TV was offered and picks from it', () => {
  const main = require('fs').readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  assert.match(main, /readyOffered\.set\(receiverId, /);
  assert.match(main, /readyEpisodes\.pickOffered\(readyOffered\.get\(e\.receiverId\), chosen\.key, e\.play\)/);
  assert.doesNotMatch(main, /readyEpisodes\.pickRow\(/, 'no fresh listing at pick time');
});

// Review 2026-12-21 #4: the card waited on a folder listing with no time limit, even for a share already found slow.
test('the episode list gives up on a folder that does not answer in time', async () => {
  const never = () => new Promise(() => {});
  const t0 = Date.now();
  assert.equal(await ready.offerFor('/m/Show.S01E02.Pilot.mkv', never, null, { timeoutMs: 50 }), null);
  assert.ok(Date.now() - t0 < 1000);
});
test('a slow source gets its card without an episode list', async () => {
  const last = require('../src/main/receiver-last');
  const e = { key: '/Volumes/nas/Show.S01E02.mkv', title: 'Show S01E02', at: 1 };
  const c = await last.choose(e, { historyGet: () => ({ pos: 600, dur: 2700 }), check: async () => ({ slow: true }), nextLocal: async () => null, frame: async () => null });
  assert.equal(c.slow, true);
  const main = require('fs').readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  assert.match(main, /if \(c\.slow\) return c\.offer;/);
  assert.match(main, /readyEpisodes\.offerFor\(c\.key, siblingsOf, noted && noted\.pack, \{ timeoutMs: READY_LIST_MS \}\)/);
});
