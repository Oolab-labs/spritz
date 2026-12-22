'use strict';
// "Up next" on the TV (mockup next/tv-next.html `carrynext`): when the last episode on this TV was watched to its end,
// the card offers the next one instead: the next file in the same folder (series-next.js), or the next episode of the
// same torrent pack, which the window notes when it sends an episode to the TV. No next episode: no card.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const proto = require('../src/main/receiver-protocol');
const L = require('../src/main/receiver-last');
const C = require('../webos-receiver/carry-on');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

function deps(over) {
  const calls = [];
  return Object.assign({
    calls,
    historyGet: (k) => null,
    check: async (src) => ({}),
    nextLocal: async (p) => null,
    frame: async (p, sec) => { calls.push(['frame', p, sec]); return 'data:image/jpeg;base64,AAAA'; }
  }, over);
}

test('a place to resume is offered as before, with its frame', async () => {
  const d = deps({ historyGet: () => ({ pos: 2530, dur: 3800 }) });
  const r = await L.choose({ key: '/tv/Show.S01E02.mkv', title: 'Show.S01E02', at: 5 }, d);
  assert.equal(r.key, '/tv/Show.S01E02.mkv');
  assert.equal(r.next, false);
  assert.equal(r.offer.positionSec, 2530);
  assert.equal(r.offer.frame, 'data:image/jpeg;base64,AAAA');
  assert.deepEqual(d.calls, [['frame', '/tv/Show.S01E02.mkv', 2530]]);
});

test('a finished episode offers the next one in its folder', async () => {
  const d = deps({ historyGet: () => ({ pos: 2815, dur: 2820 }), nextLocal: async () => ({ key: '/tv/Show.S01E03.mkv', title: 'Show.S01E03.mkv' }) });
  const r = await L.choose({ key: '/tv/Show.S01E02.mkv', title: 'Show.S01E02', at: 5 }, d);
  assert.equal(r.key, '/tv/Show.S01E03.mkv');
  assert.equal(r.next, true);
  assert.deepEqual(JSON.parse(JSON.stringify(r.offer)), { kind: 'next', title: 'Show · S01E03', finished: 'S01E02', at: 5, frame: 'data:image/jpeg;base64,AAAA' });
  assert.deepEqual(d.calls, [['frame', '/tv/Show.S01E03.mkv', 90]], 'a frame from early in the next one');
});

test('a finished episode of a torrent pack offers the noted next one, with no frame', async () => {
  const d = deps({ historyGet: () => ({ pos: 1400, dur: 1405 }) });
  const r = await L.choose({ key: 'magnet:?xt=urn:btih:abc#spritz-file=1', title: 'Show S01E02', at: 5,
    next: { key: 'magnet:?xt=urn:btih:abc#spritz-file=2', title: 'Show S01E03.mkv' } }, d);
  assert.equal(r.key, 'magnet:?xt=urn:btih:abc#spritz-file=2');
  assert.equal(r.offer.title, 'Show · S01E03');
  assert.equal('frame' in r.offer, false);
  assert.equal(d.calls.length, 0);
});

test('nothing is offered without a next episode, or when it is gone, or when the last one was barely started', async () => {
  const fin = () => ({ pos: 2815, dur: 2820 });
  assert.equal(await L.choose({ key: '/tv/Show.S01E10.mkv', title: 'Show.S01E10', at: 5 }, deps({ historyGet: fin })), null, 'end of the season');
  assert.equal(await L.choose({ key: '/tv/Show.S01E02.mkv', title: 'Show.S01E02', at: 5 },
    deps({ historyGet: fin, nextLocal: async () => ({ key: '/tv/Show.S01E03.mkv', title: 'Show.S01E03.mkv' }), check: async (s) => (s.endsWith('E03.mkv') ? { missing: true } : {}) })), null);
  assert.equal(await L.choose({ key: '/tv/Show.S01E02.mkv', title: 'Show.S01E02', at: 5 },
    deps({ historyGet: () => ({ pos: 10, dur: 2820 }), nextLocal: async () => ({ key: '/tv/Show.S01E03.mkv', title: 'x' }) })), null);
  assert.equal(await L.choose(null, deps()), null);
});

test('the store keeps the noted next episode, and drops a malformed one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rx-next-')), file = path.join(dir, 'r.json');
  const s = L.createStore(file);
  s.note('lg-1', 'magnet:x#spritz-file=1', 'E01', 1, { key: 'magnet:x#spritz-file=2', title: 'E02' });
  s.note('lg-2', '/f.mkv', 'F', 1, { key: 5 });
  s.flush();
  const t = L.createStore(file);
  assert.deepEqual(t.get('lg-1').next, { key: 'magnet:x#spritz-file=2', title: 'E02' });
  assert.equal('next' in t.get('lg-2'), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the offer of a next episode: a name and what was finished, no position', () => {
  const ok = (f) => proto.parse(proto.serialize(proto.lastwatched('sid', f))).ok;
  assert.equal(ok({ kind: 'next', title: 'Show · S01E03', finished: 'S01E02', at: 5 }), true);
  assert.equal(ok({ kind: 'next', title: 'Show · S01E03', finished: 'S01E02', at: 5, frame: 'data:image/jpeg;base64,AAAA' }), true);
  assert.equal(ok({ kind: 'later', title: 'x', at: 5 }), false);
  assert.equal(ok({ kind: 'next', title: 'x', finished: 'y'.repeat(300), at: 5 }), false);
  assert.equal(proto.lastwatched('sid', { kind: 'next', title: 'T', finished: 'F', at: 5 }).kind, 'next');
});

test('the card reads "Up next" and what was finished', () => {
  const at = new Date(2026, 11, 14, 21, 30).getTime(), now = new Date(2026, 11, 15, 9, 0).getTime();
  assert.deepEqual(C.view({ kind: 'next', title: 'Show · S01E03', finished: 'S01E02', at }, now),
    { kind: 'next', title: 'Show · S01E03', line: 'You finished S01E02 yesterday', progress: null });
  const html = read('webos-receiver/index.html');
  assert.match(html, /el\('carry-k'\)\.textContent = ask && ask\.title \? 'Episode' : next \? 'Up next' : 'You stopped here';/);
  assert.match(html, /el\('carry-resume'\)\.textContent = v\.starting \? 'Starting\\u2026' : next \? 'Play' : 'Resume';/);
  assert.match(html, /el\('carry-start'\)\.hidden = next \|\| !!v\.starting \|\| !!v\.gone;/);
  assert.doesNotMatch(html.match(/#carry \{[^}]*\}/)[0], /background|border|shadow/, 'no box around either: home is one page (design 2026-12-22)');
});

test('the window notes the next episode of a torrent pack as it sends one to the TV', () => {
  const src = read('src/renderer/renderer.js');
  assert.match(src, /soda\.receiver\.noteLast\(target\.id, currentKey, currentTitle, tvNextEpisode\(\), tvPackFiles\(\)\)/);
  const i = src.indexOf('function tvNextEpisode(');
  const ctx = { torrentQueue: [{ index: 0, name: 'S01E01.mkv' }, { index: 4, name: 'S01E02.mkv' }], torrentIdx: 0, torrentBase: 'magnet:x', SpritzEpisodeKey: require('../src/renderer/episode-key') };
  vm.createContext(ctx); vm.runInContext(src.slice(i, src.indexOf('\n}\n', i) + 2) + '\nthis.f = tvNextEpisode;', ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.f())), { key: 'magnet:x#spritz-file=4', title: 'S01E02.mkv' });
  ctx.torrentIdx = 1; assert.equal(ctx.f(), null, 'the last of the pack');
  ctx.torrentQueue = []; ctx.torrentIdx = -1; assert.equal(ctx.f(), null, 'not a pack');
});

test('main offers through choose(), and Play on a next episode opens it where its own history says', () => {
  const main = read('src/main/main.js');
  assert.match(main, /receiverLast\.choose\(lastStore\.get\(receiverId\), \{/);
  assert.match(main, /resume: chosen\.next \? true : e\.from === 'resume'/);
  assert.match(read('src/preload/preload.js'), /noteLast: \(receiverId, key, title, next, pack\) => ipcRenderer\.send\('receiver:note-last', \{ receiverId, key, title, next, pack \}\)/);
});
