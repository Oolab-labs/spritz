'use strict';
// "Continue watching" on the TV, Mac side (mockup tv-redesign/up-to-par `continue`): what was played on this TV, one card
// per title, newest first, up to 8. main.js's own code runs here, with a real folder of files and a real store.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), os = require('os');
const { mac, names, TV } = require('./helpers/tv-offers');
const { onDisk } = require('./helpers/host-path');
const proto = require('../src/main/receiver-protocol');
const last = require('../src/main/receiver-last');
const { create, MAX_SHOWN, LISTS_MAX } = require('../src/main/receiver-continue');
const KEY = require('../src/renderer/episode-key');

const MAGNET = (n) => 'magnet:?xt=urn:btih:' + String(n).repeat(40).slice(0, 40);
const PACK = [{ name: 'Show.S01E01.mkv', index: 4 }, { name: 'Show.S01E02.mkv', index: 2 }, { name: 'Show.S01E03.mkv', index: 7 }];
const sends = (o) => proto.parse(proto.serialize(proto.lastwatched('sid', o || {})));
const byName = (o, title) => [o, ...(o.more || [])].find((x) => x.title === title);

test('what this TV played, one card per title, the last one first', async (t) => {
  const m = mac(t);
  m.played(m.file('First Film.mkv')); m.played(m.file('Second Film.mkv')); m.played(m.file('Third Film.mkv')); m.played(path.join(m.films, 'First Film.mkv'), { pos: 900 });
  const o = await m.offer();
  assert.deepEqual(names(o), ['First Film', 'Third Film', 'Second Film']);
  assert.deepEqual([o.positionSec, o.durationSec], [900, 3000]);
  assert.equal(sends(o).ok, true, sends(o).why);
});

test('a show is one title: a season pack, or its episodes in one folder; other things are not joined', async (t) => {
  const m = mac(t);
  m.played(KEY.make(MAGNET(1), 4), { title: 'Show.S01E01.mkv', pack: PACK }); m.played(KEY.make(MAGNET(1), 2), { title: 'Show.S01E02.mkv', pack: PACK });
  for (const e of ['Other.Show.S02E01.mkv', 'Other.Show.S02E02.mkv', 'Film 1.mkv', 'Film 2.mkv']) m.played(m.file(e));
  // Episodes downloaded one by one, each its own torrent, stay apart: joining them is a decision for later.
  m.played(KEY.make(MAGNET(2), 0), { title: 'Third.Show.S01E01.mkv' }); m.played(KEY.make(MAGNET(3), 0), { title: 'Third.Show.S01E02.mkv' });
  m.played('https://example.com/a.mp4', { title: 'A link' }); m.played('https://example.com/b.mp4', { title: 'Another link' });
  assert.deepEqual(names(await m.offer()), ['Another link', 'A link', 'Third Show · S01E02', 'Third Show · S01E01', 'Film 2', 'Film 1', 'Other Show · S02E02', 'Show · S01E02']);
});

test('the same torrent opened from another copy of its link is the same title', () => {
  const e = (src) => ({ key: KEY.make(src, 2), title: 'x', at: 1 });
  assert.equal(last.titleOf(e(MAGNET('a') + '&dn=Show&tr=udp%3A%2F%2Fone')), last.titleOf(e(MAGNET('A') + '&tr=udp%3A%2F%2Ftwo')));
  assert.notEqual(last.titleOf(e(MAGNET('a'))), last.titleOf(e(MAGNET('b'))));
  assert.notEqual(last.titleOf({ key: KEY.make('/dl/one.torrent', 0) }), last.titleOf({ key: KEY.make('/dl/two.torrent', 0) }));
  assert.equal(last.titleOf({ key: KEY.make('/dl/one.torrent', 0) }), last.titleOf({ key: KEY.make('/dl/one.torrent', 5) }));
  assert.notEqual(last.titleOf({ key: KEY.make('/dl/Show.S01E01.torrent', 0) }), last.titleOf({ key: KEY.make('/dl/Show.S01E02.torrent', 0) }), 'two torrents, whatever they are called');
});

test('left out: gone from the Mac until it is back, barely begun, over with nothing after it', async (t) => {
  const m = mac(t), away = m.played(m.file('Away.mkv'));
  m.played(m.file('Barely.mkv'), { pos: 12 }); m.over(m.played(m.file('Over.mkv'))); m.played(m.file('Here.mkv')); m.played(m.file('Here Too.mkv'));
  fs.renameSync(away, away + '.moved');
  assert.deepEqual(names(await m.offer()), ['Here Too', 'Here']);
  fs.renameSync(away + '.moved', away);
  assert.deepEqual(names(await m.offer()), ['Here Too', 'Here', 'Away']);
});

test('an episode that is over gives way to the next one, from the folder or the pack', async (t) => {
  const m = mac(t); m.file('Show.S01E02.mkv');
  m.over(m.played(m.file('Show.S01E01.mkv')));
  m.over(m.played(KEY.make(MAGNET(1), 4), { title: 'Pack.S01E01.mkv', next: { key: KEY.make(MAGNET(1), 2), title: 'Pack.S01E02.mkv' } }));
  const o = await m.offer();
  assert.deepEqual([o, o.more[0]].map((x) => [x.kind, x.title, x.finished]), [['next', 'Pack · S01E02', 'S01E01'], ['next', 'Show · S01E02', 'S01E01']]);
  assert.equal(sends(o).ok, true);
});

test('eight at most, and one that can\'t be offered makes room for an older one', async (t) => {
  const m = mac(t); for (let i = 1; i <= 12; i++) m.played(m.file('Film ' + String.fromCharCode(64 + i) + '.mkv'));
  assert.equal(MAX_SHOWN, 8);
  assert.deepEqual(names(await m.offer()), ['L', 'K', 'J', 'I', 'H', 'G', 'F', 'E'].map((x) => 'Film ' + x));
  fs.unlinkSync(path.join(m.films, 'Film K.mkv'));
  assert.deepEqual(names(await m.offer()), ['L', 'J', 'I', 'H', 'G', 'F', 'E', 'D'].map((x) => 'Film ' + x));
});

test('one title is the card it always was, and none is nothing', async (t) => {
  const m = mac(t); assert.equal(await m.offer(), null);
  m.played(m.file('Film.mkv')); const o = await m.offer();
  assert.deepEqual(Object.keys(o).sort(), ['at', 'durationSec', 'frame', 'id', 'positionSec', 'title']);
  assert.equal(sends(o).ok, true);
});

test('the switch in Settings: off, only the last film, as before; a TV on its home screen follows at once', async (t) => {
  const m = mac(t, { told: false }); m.played(m.file('Older.mkv')); m.played(m.file('Newer.mkv'));
  assert.deepEqual(names(await m.offer()), ['Newer'], 'the window has not said yet'); m.setting(true); m.did.announced.length = 0;
  m.setting(false); assert.deepEqual(m.did.announced, [TV]);
  assert.deepEqual(names(await m.offer()), ['Newer']);
  fs.unlinkSync(path.join(m.films, 'Newer.mkv')); assert.equal(await m.offer(), null, 'not an older one in its place');
  m.setting(false); assert.deepEqual(m.did.announced, [TV], 'nothing new to say');
  m.setting(true); assert.deepEqual(m.did.announced, [TV, TV]);
  assert.deepEqual(names(await m.offer()), ['Older']);
});

test('ids say nothing about the film, stay the same from one offer to the next, and differ between TVs', async (t) => {
  const m = mac(t); m.played(m.file('Film.mkv')); m.played(m.file('Show.S01E01.mkv'));
  const a = await m.offer(); m.played(m.file('Show.S01E02.mkv')); const b = await m.offer();
  assert.match(a.id, /^[0-9a-f]{16}$/); assert.equal(a.id, b.id, 'the show, one episode on'); assert.equal(a.more[0].id, b.more[0].id);
  assert.notEqual(a.id, a.more[0].id);
  m.lastStore.note('den', path.join(m.films, 'Film.mkv'), 'Film.mkv', 1); const den = await m.tvOffers.offer('den', true);
  assert.notEqual(den.id, b.more[0].id);
  assert.doesNotMatch(JSON.stringify({ ...b, frame: '' }), /films|\/|\.mkv|magnet/, 'and no path anywhere');
});

test('the first title has its picture in the offer; the others follow, each with its id', async (t) => {
  const m = mac(t); m.played(KEY.make(MAGNET(1), 0), { title: 'A torrent' });
  m.file('Show.S01E02.mkv'); m.over(m.played(m.file('Show.S01E01.mkv'))); m.played(m.file('Older.mkv'), { pos: 700 }); m.played(m.file('Newer.mkv'), { pos: 800 });
  const o = await m.offer();
  assert.equal(Buffer.from(o.frame.split(',')[1], 'base64').toString('latin1').slice(2), 'Newer.mkv@800');
  assert.deepEqual(o.more.map((x) => 'frame' in x), [false, false, false]); assert.deepEqual(m.did.grabbed, ['Newer.mkv'], 'the list does not wait for the others');
  assert.deepEqual(await m.pictures(), [[o.more[0].id, 'Older.mkv@700'], [o.more[1].id, 'Show.S01E02.mkv@90']], 'none for a torrent');
  await m.offer(); await m.pictures(); assert.deepEqual(m.did.grabbed, ['Newer.mkv', 'Older.mkv', 'Show.S01E02.mkv'], 'grabbed once');
});

test('pictures stop when the TV can\'t take them, when a newer offer is out, and for a TV that was removed', async () => {
  const s = slowly({ frames: true }); s.add('a', 'b', 'c', 'd'); await s.c.offer(TV, true);
  let sent = 0; await s.c.pictures(TV, () => { sent++; return false; }); assert.equal(sent, 1, 'not sent: no more');
  let newer = null; sent = 0;
  await s.c.pictures(TV, () => { if (++sent === 1) newer = s.c.offer(TV, true); return true; }); // it is out before the third picture is ready
  await newer; assert.ok(sent < 3, sent + ' sent for the old list');
  sent = 0; await s.c.pictures(TV, () => { sent++; return true; }); assert.equal(sent, 3);
  const late = s.c.offer(TV, true); s.c.forget(TV); assert.equal(await late, undefined);
  await s.c.pictures(TV, () => assert.fail('to a TV that was removed'));
});

test('only the newest title is fetched ahead', async (t) => {
  const m = mac(t); m.played(m.file('Older.mkv')); const k = m.played(m.file('Newer.mkv'));
  await m.offer(); assert.deepEqual(m.did.ready, [k]);
});

// ---- what the TV asks for ----------------------------------------------------------------------------------------

test('Resume and Start over open the title the id stands for', async (t) => {
  const m = mac(t), a = m.played(m.file('Older.mkv')); m.played(m.file('Newer.mkv')); const o = await m.offer();
  await m.ask({ from: 'resume', id: o.more[0].id }); await m.ask({ from: 'start', id: o.more[0].id });
  assert.deepEqual(m.did.events, [[a, 'Older', true, 7], [a, 'Older', false, 7]]);
  assert.deepEqual([m.did.answers, m.did.announced], [[], []]);
});

test('a TV app that knows no ids means the first title, as before', async (t) => {
  const m = mac(t); m.played(m.file('Older.mkv')); const b = m.played(m.file('Newer.mkv'));
  await m.offer(); await m.ask({ from: 'resume' }); assert.deepEqual(m.did.events, [[b, 'Newer', true, 7]]);
  const fresh = mac(t), c = fresh.played(fresh.file('Film.mkv')); await fresh.ask({ from: 'resume' });
  assert.deepEqual(fresh.did.events, [[c, 'Film', true, 7]], 'even before this Mac has made an offer');
});

test('"Up next" always goes on from its own place', async (t) => {
  const m = mac(t), next = m.file('Show.S01E02.mkv'); m.played(m.file('Film.mkv')); m.over(m.played(m.file('Show.S01E01.mkv')));
  const o = await m.offer(); await m.ask({ from: 'start', id: o.id });
  assert.deepEqual(m.did.events, [[next, 'Show · S01E02', true, 7]]);
});

test('a picked episode is the row that was shown, of that title, from its start when it is over', async (t) => {
  const m = mac(t); for (const f of ['Show.S01E01.mkv', 'Show.S01E02.mkv', 'Show.S01E03.mkv']) m.file(f);
  m.played(path.join(m.films, 'Show.S01E02.mkv')); m.played(m.file('Else/Film.mkv')); m.places.set(path.join(m.films, 'Show.S01E03.mkv'), { pos: 2990, dur: 3000 });
  const o = await m.offer(), show = byName(o, 'Show · S01E02'); assert.equal(show.episodes.items.length, 3); assert.equal(show.episodes.now, 1);
  fs.unlinkSync(path.join(m.films, 'Show.S01E01.mkv')); // the folder changes after the list was shown
  for (const play of [2, 1]) await m.ask({ from: 'episode', play, id: show.id });
  assert.deepEqual(m.did.events.map((e) => [path.basename(e[0]), e[2]]), [['Show.S01E03.mkv', false], ['Show.S01E02.mkv', true]]);
  await m.ask({ from: 'episode', play: 9, id: show.id }); await m.ask({ from: 'episode', play: 0, id: o.id });
  assert.deepEqual([m.did.answers, m.did.events.length], [[['refused', 'changed', 7], ['refused', 'changed', 7]], 2], 'no such row; no list with that title');
});

test('a film that has left the Mac: the TV is told so and gets a list without it', async (t) => {
  const m = mac(t); m.played(m.file('Older.mkv')); m.played(m.file('Newer.mkv')); const o = await m.offer();
  fs.unlinkSync(path.join(m.films, 'Older.mkv')); await m.ask({ from: 'resume', id: o.more[0].id });
  assert.deepEqual([m.did.events, m.did.answers, m.did.announced], [[], [['refused', 'gone', 7]], [TV]]);
  assert.deepEqual(names(await m.offer()), ['Newer']);
  // Also as the only one. A TV app that knows no ids cannot be refused: the message that takes its card away names the film.
  fs.unlinkSync(path.join(m.films, 'Newer.mkv')); await m.ask({ from: 'resume', id: o.id }); await m.ask({ from: 'resume' });
  assert.deepEqual([m.did.answers.length, m.did.announced], [2, [TV, TV, 'Newer']]);
});

test('ids outlive Spritz: one from before it was started, or before the offer is ready, still means its film', async (t) => {
  const m = mac(t), a = m.played(m.file('Older.mkv')); m.played(m.file('Newer.mkv')); const o = await m.offer();
  const again = create({ store: m.lastStore, choose: async (e) => ({ key: e.key, offer: { title: e.title } }), episodes: async () => null, picture: async () => null, over: () => false, gone: async () => null });
  assert.deepEqual((await again.request(TV, { id: o.more[0].id, from: 'resume' })).key, a);
  assert.deepEqual(await again.request('den', { id: o.more[0].id, from: 'resume' }), { refused: 'changed' }, 'on that TV only');
  await again.request(TV, { id: o.more[0].id, from: 'remove' }); assert.deepEqual(names(await m.offer()), ['Newer']);
});

test('a title that can\'t be opened any more, or an id from before Spritz was started: a refusal and a new list', async (t) => {
  const m = mac(t); m.played(m.file('Older.mkv')); m.played(m.file('Newer.mkv')); const o = await m.offer();
  m.over(path.join(m.films, 'Older.mkv')); await m.ask({ from: 'resume', id: o.more[0].id }); await m.ask({ from: 'resume', id: 'a'.repeat(16) });
  assert.deepEqual([m.did.events, m.did.answers, m.did.announced], [[], [['refused', 'changed', 7], ['refused', 'changed', 7]], [TV, TV]]);
});

test('Remove from list takes the title off this TV only, and touches neither the film nor its place', async (t) => {
  const m = mac(t), a = m.played(m.file('Show.S01E01.mkv')); m.played(m.file('Film.mkv')); m.lastStore.note('den', a, 'x', 1);
  const o = await m.offer(); await m.ask({ from: 'remove', id: o.more[0].id });
  assert.deepEqual([m.did.events, m.did.answers, m.did.announced], [[], [], [TV]]);
  assert.deepEqual(names(await m.offer()), ['Film']);
  assert.ok(fs.existsSync(a)); assert.ok(m.places.get(a)); assert.equal(m.lastStore.get('den').key, a);
  await m.ask({ from: 'remove', id: 'b'.repeat(16) }); assert.deepEqual(names(await m.offer()), ['Film'], 'an unknown id removes nothing');
  m.played(a); assert.deepEqual(names(await m.offer()), ['Show · S01E01', 'Film'], 'playing it again brings it back');
});

// ---- the store ---------------------------------------------------------------------------------------------------

test('the store: twenty titles, kept across a restart, and a file an older Spritz still reads', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-last-')), file = path.join(dir, 'r.json'); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const s = last.createStore(file); for (let i = 0; i < 25; i++) s.note('lg', '/films/' + String.fromCharCode(65 + i) + '.mkv', 'T' + i, i);
  const again = last.createStore(file); assert.equal(again.list('lg').length, last.MAX_TITLES); assert.equal(last.MAX_TITLES, 20);
  assert.deepEqual([again.get('lg').title, again.list('lg')[19].title], ['T24', 'T5']);
  const raw = JSON.parse(fs.readFileSync(file, 'utf8')); assert.deepEqual([raw.lg.key, raw.lg.title, raw.lg.at], ['/films/Y.mkv', 'T24', 24], 'the last one where it always was');
  fs.writeFileSync(file, JSON.stringify({ lg: { key: '/films/F.mkv', title: 'F', at: 1 }, bad: { key: '/x', title: 'X', at: 1, more: [{ key: 5 }, 'no', { key: '/y', title: 'Y', at: 0 }] } }));
  const old = last.createStore(file); assert.deepEqual(old.list('lg').map((e) => e.title), ['F']); assert.deepEqual(old.list('bad').map((e) => e.title), ['X', 'Y']);
  old.forget('lg'); assert.deepEqual([old.list('lg'), old.get('lg')], [[], null]);
});

test('an episode that ends is over in every TV\'s list, also when it was not the last one played', (t) => {
  const m = mac(t), a = m.played(m.file('Show.S01E01.mkv')); m.played(m.file('Film.mkv')); m.lastStore.note('den', a, 'x', 1);
  m.lastStore.ended(a); assert.deepEqual([m.lastStore.list(TV)[1].ended, m.lastStore.get('den').ended, m.lastStore.get(TV).ended], [true, true, undefined]);
});

// ---- disks that do not answer, and long lists ----------------------------------------------------------------------
// Which disk a film is on is read from its path, by the rule of the computer Spritz runs on (local-path.js diskOf). So
// these films are named as that computer names them: on the Mac '/Volumes/NAS/a.mkv', '/Volumes/USB/d.mkv' and, on its
// own disk, '/films/c.mkv'; on Windows 'N:\a.mkv', 'U:\d.mkv' and 'C:\films\c.mkv'.
const NAS = (name) => onDisk('NAS', name), USB = (name) => onDisk('USB', name), OWN = (name) => onDisk(null, name);

function slowly({ hangs = [], late = [], lists = {}, frames = false, awake, again } = {}) {
  const asked = [], entries = [], store = { list: () => entries, get: () => entries[0], remove() {} };
  const c = create({ store, awake, again, waitMs: 60, slowMs: 30, picture: () => new Promise((r) => setTimeout(r, 15, 'jpeg')), over: () => false, gone: async () => null,
    choose: async (e, slow) => { asked.push(e.key + (slow ? ' (not checked)' : '')); if (hangs.includes(e.key) && !slow) await new Promise(() => {}); if (late.includes(e.key) && !slow) await new Promise((r) => setTimeout(r, 40));
      return { offer: { title: e.key, positionSec: 1, durationSec: 2, at: 1 }, key: e.key, next: false, slow, still: frames ? { file: e.key, sec: 1 } : null }; },
    episodes: async (key) => (lists[key] ? { key, list: { show: '', season: '', items: Array.from({ length: 200 }, () => ({ label: 'x'.repeat(lists[key]), n: 1 })), now: 0 }, rows: [] } : null) });
  return { c, asked, add: (...keys) => keys.forEach((key) => entries.push({ key, title: key, at: 1 })) };
}

test('a drive that hangs holds up one title once: the rest of the list is there, and the drive is left alone', async () => {
  const s = slowly({ hangs: [NAS('a.mkv'), NAS('b.mkv')] }); s.add(NAS('a.mkv'), OWN('c.mkv'), NAS('b.mkv'), USB('d.mkv'));
  const began = Date.now(), o = await s.c.offer(TV, true);
  assert.deepEqual(names(o), [OWN('c.mkv'), NAS('b.mkv'), USB('d.mkv')]); assert.ok(Date.now() - began < 1000);
  assert.deepEqual(s.asked, [NAS('a.mkv'), OWN('c.mkv'), NAS('b.mkv') + ' (not checked)', USB('d.mkv')]);
});

test('a drive that was asleep: one more offer once it answers, and only one', async () => {
  const wake = {}, hangs = [USB('a.mkv')], told = [], waits = [], clear = (list) => list.splice(0);
  const s = slowly({ hangs, awake: (e) => { waits.push(e.key); return new Promise((r) => { wake[e.key] = r; }); }, again: (id) => { told.push(id); return s.c.offer(id, true); } });
  s.add(USB('a.mkv'), USB('b.mkv'), OWN('c.mkv'));
  assert.deepEqual(names(await s.c.offer(TV, true)), [USB('b.mkv'), OWN('c.mkv')]); assert.deepEqual([told, waits], [[], [USB('a.mkv')]], 'not until it answers');
  await s.c.offer('den', true); assert.equal(waits.length, 1, 'one check waits for a drive, however many TVs do');
  clear(s.asked); wake[USB('a.mkv')](); await new Promise((r) => setTimeout(r, 200)); assert.deepEqual([...told].sort(), [TV, 'den'].sort());
  assert.ok(s.asked.includes(USB('a.mkv')), 'asked again'); assert.equal(waits.length, 1, 'still slow the second time: it is left at that');
  // A newer offer has seen to it, or the TV was removed.
  await s.c.offer(TV, true); assert.equal(waits.length, 2); clear(hangs); await s.c.offer(TV, true); s.c.forget('den'); clear(told); wake[USB('a.mkv')](); await new Promise((r) => setTimeout(r, 60)); assert.deepEqual(told, []);
  const bad = slowly({ hangs: [USB('a.mkv')], awake: () => { throw new Error('no'); } }); bad.add(USB('a.mkv'), OWN('c.mkv')); assert.deepEqual(names(await bad.c.offer(TV, true)), [OWN('c.mkv')], 'the offer itself never depends on it');
  // main waits for the file itself, there or not.
  const { answers } = require('../src/main/recent-files'); assert.deepEqual([await answers(__filename), await answers('/no/such/file')], [true, false]);
});

test('a drive that answers late is not asked about its other titles either', async () => {
  const s = slowly({ late: [NAS('a.mkv')] }); s.add(NAS('a.mkv'), NAS('b.mkv')); await s.c.offer(TV, true);
  assert.deepEqual(s.asked, [NAS('a.mkv'), NAS('b.mkv') + ' (not checked)']);
});

test('main leaves a drive alone once it has hung, and offers its titles all the same', async (t) => {
  const asked = [], m = mac(t, { exists: (p) => { asked.push(path.basename(p)); return p.startsWith(NAS('')) ? new Promise(() => {}) : Promise.resolve(true); } });
  for (const f of [NAS('a.mkv'), OWN('b.mkv'), NAS('c.mkv'), NAS('d.mkv')]) m.played(f, { title: path.basename(f, '.mkv') });
  assert.deepEqual(names(await m.offer()), ['d', 'c', 'b', 'a']); assert.deepEqual(asked, ['d.mkv', 'b.mkv']);
  assert.deepEqual(m.did.grabbed, [], 'and no picture is read from it');
});

test('episode lists are left off once they get too long together, so the message always fits', async () => {
  const s = slowly({ lists: { a: 250, b: 250, c: 250, d: 250, e: 250, f: 250, g: 20 } }); s.add('a', 'b', 'c', 'd', 'e', 'f', 'g');
  const o = await s.c.offer(TV, true), text = proto.serialize(proto.lastwatched('sid', o));
  assert.deepEqual([o, ...o.more].map((x) => 'episodes' in x), [true, true, true, true, false, false, false]);
  assert.ok(text.length < LISTS_MAX + 8192, text.length + ' bytes'); assert.equal(proto.parse(text).ok, true);
});

test('of two offers asked for at the same time only the later one is sent', async (t) => {
  const m = mac(t); m.played(m.file('Film.mkv')); const first = m.offer(); m.played(m.file('Newer.mkv')); const second = m.offer();
  assert.deepEqual([await first, names(await second)], [undefined, ['Newer', 'Film']]);
});

// ---- the messages ------------------------------------------------------------------------------------------------

test('the messages: what a TV and a Mac accept from each other', () => {
  const ID = 'a'.repeat(16), one = { title: 'F', positionSec: 1, durationSec: 2, at: 5 }, two = { ...one, id: 'b'.repeat(16) };
  const say = (type, f) => proto.parse(JSON.stringify({ v: 1, type, sid: 's', ts: 1, ...f })).ok;
  assert.equal(say('lastwatched', { ...one, id: ID, more: [two] }), true);
  for (const [why, f] of Object.entries({ 'no id on the first': { ...one, more: [two] }, 'no id on another': { ...one, id: ID, more: [one] }, 'an empty list': { ...one, id: ID, more: [] }, 'not a list': { ...one, id: ID, more: {} },
    'a bad place in it': { ...one, id: ID, more: [{ ...two, positionSec: 9 }] }, 'a path as id': { ...one, id: '/films/F.mkv' }, 'too many': { ...one, id: ID, more: Array(40).fill(two) }, 'titles without a first': { id: ID, more: [two] },
    'a link as picture': { ...one, id: ID, more: [{ ...two, frame: 'http://x/y.jpg' }] }, 'a bad kind in it': { ...one, id: ID, more: [{ ...two, kind: 'later' }] } })) assert.equal(say('lastwatched', f), false, why);
  const JPG = 'data:image/jpeg;base64,/9j/';
  assert.equal(say('lastframe', { id: ID, frame: JPG }), true); assert.equal(say('lastframe', { id: ID, frame: 'http://x/y.jpg' }), false); assert.equal(say('lastframe', { frame: JPG }), false);
  assert.ok(proto.POST_AUTH_ONLY.includes('lastframe'));
  for (const f of [{ from: 'resume' }, { from: 'resume', id: ID }, { from: 'remove', id: ID }, { from: 'episode', play: 3, id: ID }]) assert.equal(say('carryon', f), true, JSON.stringify(f));
  for (const f of [{ from: 'remove' }, { from: 'resume', id: '../x' }, { from: 'resume', id: 5 }, { from: 'delete', id: ID }]) assert.equal(say('carryon', f), false, JSON.stringify(f));
  assert.deepEqual(proto.carryon('s', { from: 'remove', id: ID }).id, ID); assert.equal('id' in proto.carryon('s', { from: 'resume' }), false);
  assert.equal(proto.answerOk({ request: 'carryon', state: 'refused', reason: 'gone' }), true);
});
