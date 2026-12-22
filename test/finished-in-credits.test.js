'use strict';
// An episode left in its credits is finished (2026-12-22). Three episodes watched that day were each left about 210 s
// before the end, 13-20 s into the credits. Spritz called a film finished only in its last 20 s, so all three stayed in
// Continue Watching, the TV offered "You stopped here" (back into the credits) instead of the next episode, and one
// watched to its very end left the TV with nothing to offer at all.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const L = require('../src/main/receiver-last');
const EP = { key: '/tv/Show.S01E04.mkv', title: 'Show.S01E04', at: 5 };
const LEFT = { pos: 1889, dur: 2100 }, CREDITS = 1874; // 211 s before the end; the credits start 226 s before it

// The real history store, over a temporary folder.
function makeHistory(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-finished-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let clock = 1e12; // each save a moment after the last
  const load = () => {
    const file = path.join(__dirname, '../src/main/history.js'), ctx = { Date: { now: () => ++clock }, module: { exports: {} }, console: { warn() {} },
      require: (n) => n === 'electron' ? { app: { getPath: () => dir } } : n.startsWith('.') ? require(path.join(path.dirname(file), n)) : require(n),
      setTimeout: () => 1, clearTimeout() {} };
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), ctx);
    return ctx.module.exports();
  };
  return { dir, load };
}

// ---- the rule ----
test('finished: from the credits when they are known, else the last tenth, at most 5 minutes, as a guess', () => {
  const { finishedBy } = require('../src/main/finished');
  assert.equal(finishedBy(LEFT, CREDITS), 'known');
  assert.equal(finishedBy({ pos: 1869, dur: 2100 }, CREDITS), null, 'the last scene is not the credits');
  assert.equal(finishedBy({ pos: 2727, dur: 3000 }, 2776), null, 'known credits win over the guess: 273 s before the end is still the story');
  assert.equal(finishedBy({ pos: 6900, dur: 7200 }, null), 'guess', 'a film: the last 5 minutes');
  assert.equal(finishedBy({ pos: 6890, dur: 7200 }, null), null);
  assert.equal(finishedBy({ pos: 1190, dur: 1320 }, null), 'guess', 'a short episode: the last tenth');
  assert.equal(finishedBy({ pos: 2084, dur: 2100 }, null), 'known', 'the last 20 s, as before');
  for (const h of [null, {}, { pos: 5 }, { pos: 5, dur: 0 }, { pos: NaN, dur: 90 }]) assert.equal(finishedBy(h, null), null);
});

// ---- what the TV offers ----
const deps = (over) => Object.assign({ historyGet: () => LEFT, check: async () => ({}), frame: async () => null,
  nextLocal: async () => ({ key: '/tv/Show.S01E05.mkv', title: 'Show.S01E05.mkv' }) }, over);

test('left in its credits, the TV offers the next episode', async () => {
  const c = await L.choose(EP, deps({ finished: () => 'known' }));
  assert.equal(c && c.next, true);
  assert.equal(c.key, '/tv/Show.S01E05.mkv');
  assert.deepEqual([c.offer.kind, c.offer.title, c.offer.finished], ['next', 'Show · S01E05', 'S01E04']);
});

test('a guess offers the next episode, but never takes the way back away', async () => {
  const next = await L.choose(EP, deps({ finished: () => 'guess' }));
  assert.equal(next.key, '/tv/Show.S01E05.mkv');
  const film = await L.choose(EP, deps({ finished: () => 'guess', nextLocal: async () => null }));
  assert.equal(film && film.next, false, 'no next one: the place to resume stays on offer');
  assert.equal(film.offer.positionSec, 1889);
  assert.equal(await L.choose(EP, deps({ finished: () => 'known', nextLocal: async () => null })), null, 'known to be over: nothing to resume');
});

test('watched to its very end, the TV still offers the next episode', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-ended-')), file = path.join(dir, 'r.json');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const s = L.createStore(file);
  s.note('lg-1', EP.key, EP.title, 5); s.note('lg-2', '/tv/Other.mkv', 'Other', 5);
  assert.equal(await L.choose(s.get('lg-1'), deps({ historyGet: () => null })), null, 'no place and not known to have ended: nothing');
  s.ended(EP.key); // its place leaves history at the end, so the TV's own record has to say so
  const again = L.createStore(file); // it survives a restart
  assert.equal((await L.choose(again.get('lg-1'), deps({ historyGet: () => null }))).key, '/tv/Show.S01E05.mkv');
  assert.equal(await L.choose(again.get('lg-2'), deps({ historyGet: () => null })), null, 'another TV, another film');
  assert.equal((await L.choose(again.get('lg-1'), deps({ historyGet: () => ({ pos: 600, dur: 2100 }) }))).next, false, 'started again since: its new place counts');
  again.note('lg-1', EP.key, EP.title, 9);
  assert.equal('ended' in again.get('lg-1'), false, 'sent to the TV again: not over');
});

// ---- what the Mac remembers about a film's credits ----
const { createStore } = require('../src/main/credits-store');
test('the credits are remembered per file, survive a restart, and stand in for the rest of the season', (t) => {
  const { dir } = makeHistory(t), file = path.join(dir, 'credits.json'), s = createStore(file);
  s.set('/tv/Show.S01E04.mkv', 1874, 2100, 'Show.S01E04.2160p');
  s.set('/tv/Show.S01E05.mkv', 2172, 2400, 'Show.S01E05.2160p');
  s.set('/tv/Show.S01E06.mkv', 2776, 3000, 'Show.S01E06.2160p');
  const r = createStore(file);
  assert.equal(r.at('/tv/Show.S01E04.mkv', 2100.3, 'Show.S01E04.2160p'), 1874);
  assert.equal(r.at('magnet:x#spritz-file=6', 2800, 'show s01e07'), 2800 - 226, 'an episode without its own: as far from the end as the season\'s middle one');
  assert.deepEqual([r.has('/tv/Show.S01E04.mkv', 2100), r.has('magnet:x#spritz-file=6', 2800)], [true, false], 'which is not the same as knowing it');
  assert.equal(r.at('/tv/Show.S02E01.mkv', 2000, 'Show.S02E01'), null, 'another season');
  assert.equal(r.at('/tv/Else.S01E07.mkv', 2000, 'Else.S01E07'), null, 'another show');
  s.set('/a/S01E04.mkv', 1874, 2100, 'S01E04');
  assert.equal(createStore(file).at('/b/S01E07.mkv', 2000, 'S01E07'), null, 'no show name to go by: these can be two shows');
  assert.equal(r.at('/films/Film 2.mkv', 5000, 'Film 2'), null, 'a film has no season');
  assert.equal(r.at('/tv/Show.S01E04.mkv', 2400, 'x'), null, 'a different cut under the same name');
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /show|tv|mkv/i, 'names and paths are not written down again');
  for (const bad of [[0, 100], [100, 100], [NaN, 100], [50, 0]]) s.set('/x', bad[0], bad[1], 'x');
  assert.equal(s.at('/x', 100, 'x'), null);
  fs.writeFileSync(file, '{broken'); assert.equal(createStore(file).at('/tv/Show.S01E04.mkv', 2100, ''), null, 'a damaged file is started again');
});
test('a title that ends in its episode number still belongs to its season', (t) => {
  const { dir } = makeHistory(t), s = createStore(path.join(dir, 'credits.json'));
  s.set('/tv/Show.S01E04.mkv', 1874, 2100, 'Show.S01E04');
  assert.equal(s.at('/tv/Show.S01E07.mkv', 2800, 'Show.S01E07'), 2800 - 226, 'a title has no file ending: .S01E07 is not one');
  assert.equal(s.at('/tv/Show.S01E07.mkv', 2800, 'Show.S01E07.mkv'), 2800 - 226);
  assert.equal(s.at('/tv/Show.S02E01.mkv', 2800, 'Show.S02E01'), null, 'another season');
  assert.equal(s.at('/tv/Else.S01E07.mkv', 2800, 'Else.S01E07'), null, 'another show');
});
test('it keeps the 500 most recent', (t) => {
  const { dir } = makeHistory(t), file = path.join(dir, 'credits.json'), clock = Date.now; let at = 1e12;
  t.after(() => { Date.now = clock; }); Date.now = () => at++;
  const s = createStore(file); for (let i = 0; i < 503; i++) s.set('/f' + i, 900, 1000, '');
  assert.deepEqual([s.at('/f2', 1000, ''), s.at('/f3', 1000, ''), s.at('/f502', 1000, '')], [null, 900, 900]);
});

// ---- the main process, as wired ----
function mainHistory(t, over) {
  const main = read('src/main/main.js'), handlers = {};
  const a = main.indexOf('// ---- watch history / resume ----'), b = main.indexOf('// Google Cast engine state', a);
  const rule = (main.match(/^ {2}const finishedOf = .*$/m) || [])[0];
  assert.ok(a > 0 && b > a && rule);
  const { dir, load } = makeHistory(t), history = load(), ended = [], logs = [], watched = [], creditPoints = createStore(path.join(dir, 'credits.json'));
  const on = (n, f) => { handlers[n] = f; };
  const ctx = Object.assign({ ipcMain: { on, handle: on }, history, castEngine: 'mpv', castLog() {}, castPositionLog: null,
    lastStore: { ended: (k) => ended.push(k) }, markMissing: async (l) => l, creditPoints,
    creditsWatch: (...x) => watched.push(x), creditsLog: (m) => logs.push(m) }, require('../src/main/finished'), over);
  vm.runInNewContext(rule + main.slice(a, b), ctx);
  return { history, creditPoints, ended, logs, watched, call: (n, p) => handlers[n]({}, p) };
}

test('Continue Watching leaves out what is finished, before it takes its twelve', async (t) => {
  const m = mainHistory(t);
  const save = (src, pos, dur) => { m.history.save(src, pos, dur, path.basename(src)); };
  save('/films/Film.mkv', 600, 6000);
  for (let i = 1; i <= 14; i++) { save('/tv/Show.S01E' + String(i).padStart(2, '0') + '.mkv', 1889, 2100); m.creditPoints.set('/tv/Show.S01E' + String(i).padStart(2, '0') + '.mkv', 1874, 2100, ''); }
  const row = await m.call('history:recents', { n: 12 });
  assert.deepEqual(Array.from(row, (e) => e.src), ['/films/Film.mkv'], 'fourteen finished episodes no longer push the film off the row');
});

test('a season pack keeps its card: it is the only way back into the pack', async (t) => {
  const m = mainHistory(t);
  for (const i of [3, 4]) { m.history.save('magnet:x#spritz-file=' + i, 1889, 2100, 'Show S01E0' + i); m.creditPoints.set('magnet:x#spritz-file=' + i, 1874, 2100, ''); }
  const row = await m.call('history:recents', { n: 12 });
  assert.deepEqual(Array.from(row, (e) => e.src), ['magnet:x#spritz-file=4']);
});

test('a saved place says whether the film is over; the end of a film is told to the TV\'s record', async (t) => {
  const m = mainHistory(t);
  m.call('history:save', { src: '/tv/Show.S01E04.mkv', pos: 1889, dur: 2100, title: 'Show.S01E04' });
  assert.equal((await m.call('history:get', { src: '/tv/Show.S01E04.mkv' })).finished, null);
  m.creditPoints.set('/tv/Show.S01E04.mkv', 1874, 2100, 'Show.S01E04');
  const got = await m.call('history:get', { src: '/tv/Show.S01E04.mkv' });
  assert.deepEqual([got.pos, got.finished], [1889, 'known']);
  assert.equal(await m.call('history:get', { src: '/none' }), null);
  m.call('history:remove', { src: 'magnet:x' });
  assert.deepEqual(m.ended, [], 'forgetting an entry is not finishing the film');
  m.call('history:remove', { src: '/tv/Show.S01E04.mkv', finished: true });
  assert.deepEqual(m.ended, ['/tv/Show.S01E04.mkv']);
  assert.equal(m.history.get('/tv/Show.S01E04.mkv'), null);
});

test('leaving a film is logged against its credits, without its name', (t) => {
  const m = mainHistory(t);
  m.creditPoints.set('/tv/Show.S01E04.mkv', 1874, 2100, 'Show.S01E04');
  m.call('history:save', { src: '/tv/Show.S01E04.mkv', pos: 1889, dur: 2100, title: 'Show.S01E04' });
  assert.deepEqual(m.logs, [], 'not at every save');
  assert.deepEqual(m.watched, [['/tv/Show.S01E04.mkv', 2100, 'Show.S01E04']], 'every save lets the finder look');
  m.call('history:save', { src: '/tv/Show.S01E04.mkv', pos: 1889, dur: 2100, title: 'Show.S01E04', left: true });
  assert.equal(m.logs.length, 1);
  assert.match(m.logs[0], /211 s before the end.*226 s before the end/);
  assert.doesNotMatch(m.logs[0], /Show|mkv/);
});

test('the finder is given the finished download, or a file on this Mac\'s own drives', async () => {
  const main = read('src/main/main.js'), a = main.indexOf("const { finishedBy, unfinished } = require('./finished')"), b = main.indexOf('// "You stopped here" on the TV (receiver-last.js)', a);
  assert.ok(a > 0 && b > a);
  let given = null; const asked = [];
  const stubs = { './finished': require('../src/main/finished'), './credits-store': { createStore: () => ({ has() {}, set() {}, at: () => null }) }, '../renderer/episode-key': require('../src/renderer/episode-key'),
    './credits': { createWatcher: (o) => { given = o; return () => {}; }, onThisMac: async (f) => { asked.push(f); return !f.startsWith('/Volumes/NAS'); } } };
  vm.runInNewContext(main.slice(a, b), { require: (n) => stubs[n], path, app: { getPath: () => '/data' }, binPath: (n) => n, FFMPEG: 'ffmpeg', console: { log() {} },
    torrent: { completeFile: (src, i) => (src === 'magnet:x' && i === 4 ? '/dl/E05.mkv' : null) } });
  assert.equal(await given.fileOf('magnet:x#spritz-file=4'), '/dl/E05.mkv');
  assert.equal(await given.fileOf('magnet:x#spritz-file=5'), null, 'still downloading: ask again');
  assert.equal(await given.fileOf('/dl/pack.torrent#spritz-file=5'), null, 'the .torrent file itself is not a film');
  assert.equal(await given.fileOf('https://example.com/a.mp4'), null);
  assert.deepEqual(asked, [], 'none of these is a file to look for on a drive');
  assert.equal(await given.fileOf('/films/a.mkv'), '/films/a.mkv');
  assert.equal(await given.fileOf('/Volumes/NAS/a.mkv'), false, 'never, so it is not asked again');
});

test('an episode picked on the TV\'s home screen starts from its beginning when it is over', async () => {
  const main = read('src/main/main.js'), a = main.indexOf("receivers.on('carryon'"), b = main.indexOf("receivers.on('track-request-error'", a);
  assert.ok(a > 0 && b > a);
  const pick = async (over, place) => {
    let handler = null; const sent = [];
    vm.runInNewContext(main.slice(a, b), { receivers: { on: (n, f) => { handler = f; }, command() {}, announceLast() {} }, send: (n, e) => sent.push(e), history: { get: () => place }, finishedOf: () => over,
      lastWatchedChoice: async () => ({ key: '/tv/Show.S01E05.mkv', next: true, offer: { title: 'x' } }), readyOffered: new Map([['lg', { key: '/tv/Show.S01E05.mkv', rows: [{ key: '/tv/Show.S01E04.mkv', title: 'E04' }] }]]),
      readyEpisodes: require('../src/main/receiver-ready-episodes'), goneTitle: async () => null });
    await handler({ receiverId: 'lg', from: 'episode', play: 0, req: 1 });
    return [sent[0].key, sent[0].resume];
  };
  assert.deepEqual(await pick('known', LEFT), ['/tv/Show.S01E04.mkv', false]);
  assert.deepEqual(await pick('guess', LEFT), ['/tv/Show.S01E04.mkv', true], 'only a guess: from where it was left');
  assert.deepEqual(await pick(null, null), ['/tv/Show.S01E04.mkv', true]);
});

// ---- the window ----
function resume(entry, over) {
  const r = read('src/renderer/renderer.js'), offers = [], seeks = [];
  const ctx = Object.assign({ currentKey: '/tv/Show.S01E04.mkv', currentTitle: '', engine: 'mpv', resumeReady: false, lastSaveT: 0, pendingResume: null, resumeFloor: 0, handBackNote: null,
    st: { duration: 2100 }, subtitleOwner: () => ({}), ownsSubtitle: () => true, showResume: (p) => offers.push(p), updateNowPlaying() {},
    soda: { history: { get: async () => entry, save() {} }, player: { seek: (p) => seeks.push(p) } } }, over);
  vm.createContext(ctx);
  vm.runInContext(r.slice(r.indexOf('async function maybeOfferResume()'), r.indexOf('let resumeOwner =')) + '\nthis.offer = maybeOfferResume;', ctx);
  return { offers, seeks, open: () => ctx.offer() };
}
test('opening a finished episode again starts it, with no offer to go back into its credits', async () => {
  const over = resume(Object.assign({ finished: 'known' }, LEFT));
  await over.open(); assert.deepEqual([over.offers, over.seeks], [[], []]);
  const guess = resume(Object.assign({ finished: 'guess' }, LEFT));
  await guess.open(); assert.deepEqual(guess.offers, [1889], 'only a guess: Resume is still offered');
  const card = resume(Object.assign({ finished: 'known' }, LEFT), { pendingResume: '/tv/Show.S01E04.mkv' });
  await card.open(); assert.deepEqual(card.seeks, [1889], 'a Continue Watching card goes where it says');
});

test('the window says when a film ran to its end, and when it is being left', () => {
  const r = read('src/renderer/renderer.js'), pre = read('src/preload/preload.js'), sent = [];
  const api = {}; // the real preload lines
  vm.runInNewContext('this.h = {' + pre.slice(pre.indexOf('get: (src)', pre.indexOf('history: {')), pre.indexOf('recents:', pre.indexOf('history: {'))) + '}', Object.assign(api, { ipcRenderer: { send: (n, p) => sent.push([n, JSON.parse(JSON.stringify(p))]), invoke() {} } }));
  const ctx = { currentKey: '/tv/a.mkv', currentTitle: 'a', engine: 'mpv', resumeReady: true, lastSaveT: 0, resumeFloor: 0, lastRemotePos: 0, lastRemoteDur: 0, advancing: false, castWatchdog: null,
    st: { duration: 2100, currentTime: 1889, ended: false }, soda: { history: api.h }, nextTarget: () => null, showEnded() {} };
  vm.createContext(ctx);
  const cut = (a, b) => r.slice(r.indexOf(a), r.indexOf(b, r.indexOf(a)));
  vm.runInContext(cut('function onEnded(', '\n// The finished state') + cut('function saveProgress(', 'let resumeOwner =') + '\nthis.end = onEnded; this.flush = flushProgress; this.save = saveProgress;', ctx);
  ctx.save(1700); ctx.flush(); ctx.end(true);
  assert.deepEqual(sent.map(([n, p]) => [n, !!p.left, !!p.finished]), [['history:save', false, false], ['history:save', true, false], ['history:remove', false, true]]);
  ctx.engine = 'receiver'; ctx.lastRemotePos = 1889; ctx.lastRemoteDur = 2100; ctx.flush();
  assert.equal(sent.at(-1)[1].left, true, 'on a TV too');
});
