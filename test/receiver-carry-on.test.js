'use strict';
// "You stopped here", part 3 (mockup next/tv-next.html `carryon`): the card on the TV, its Resume / Start over request,
// and how the Mac answers. The TV never names a file: it says only "resume" or "start"; the Mac opens what IT offered
// to that TV (receiver-last.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const withTvRequest = require('./helpers/tv-request-ctx');
const fs = require('fs'), path = require('path'), vm = require('vm');
const proto = require('../src/main/receiver-protocol');
const L = require('../src/main/receiver-last');
const C = require('../webos-receiver/carry-on');
const trust = require('../webos-receiver/receiver-trust');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

test('episodes read as the show and the episode, films as they are', () => {
  assert.equal(L.displayTitle('Show.Name.S01E03.1080p.WEB-DL.x264'), 'Show Name · S01E03');
  assert.equal(L.displayTitle('the_office_s2e10'), 'the office · S02E10');
  assert.equal(L.displayTitle('S01E03'), 'S01E03');
  assert.equal(L.displayTitle('A Film (2019)'), 'A Film (2019)');
  assert.equal(L.offer({ key: '/x', title: 'Show.S01E03.mkv', at: 1 }, { pos: 100, dur: 1500 }, false).title, 'Show · S01E03');
});

test('the request: authenticated only, and only "resume" or "start"', () => {
  assert.equal(proto.PRE_AUTH_ALLOWED.includes('carryon'), false, 'an unproven TV cannot ask');
  const ok = (from) => proto.parse(proto.serialize(proto.carryon('sid', { from }))).ok;
  assert.equal(ok('resume'), true);
  assert.equal(ok('start'), true);
  assert.equal(ok('/Users/x/film.mkv'), false);
  assert.equal(ok(undefined), false);
  assert.equal(trust.mayReport('carryon', false), false, 'the TV does not ask before the Mac has proved itself');
  assert.equal(trust.accepts('lastwatched', { authed: true }), true, 'the TV takes the offer from a proven Mac');
  assert.equal(trust.accepts('lastwatched', { authed: false }), false);
});

test('the card says what and where', () => {
  const at = new Date(2026, 11, 14, 21, 30).getTime(), now = new Date(2026, 11, 15, 9, 0).getTime();
  assert.deepEqual(C.view({ title: 'Show · S01E03', positionSec: 2530, durationSec: 3800, at }, now),
    { title: 'Show · S01E03', line: '42:10 of 1:03:20 · yesterday', progress: 2530 / 3800 });
  assert.equal(C.view({ title: 'F', positionSec: 65, durationSec: 600, at: now }, now).line, '1:05 of 10:00 · today');
  assert.equal(C.view({ title: 'F', positionSec: 65, durationSec: 600, at: now - 4 * 864e5 }, now).line, '1:05 of 10:00 · 4 days ago');
  assert.equal(C.view({ title: '', positionSec: 65, durationSec: 600, at: now }, now).title, 'Your last film');
  assert.equal(C.view({}, now), null, 'nothing to offer');
  assert.equal(C.view(null, now), null);
});

test('the TV shows the card on the ready screen and asks with OK', () => {
  const html = read('webos-receiver/index.html');
  assert.match(html, /<script src="carry-on\.js"><\/script>/);
  assert.match(html, /id="carry" hidden/);
  assert.match(html, /if \(m\.type === 'lastwatched'\) return void noteLastWatched\(m\);/);
  assert.match(html, /send\('carryon', \{ from: from \}\)/);
  assert.match(html, /'carry-resume', 'carry-start'/, 'the remote reaches both buttons');
});

// The renderer's answer, run for real over a slice of renderer.js.
function answer() {
  const src = read('src/renderer/renderer.js');
  const i = src.indexOf('function carryOnFromTv(');
  assert.ok(i >= 0, 'renderer has carryOnFromTv');
  const body = src.slice(i, src.indexOf('\n}\n', i) + 2);
  const calls = [];
  const ctx = {
    st: { paused: true, ended: false, currentTime: 0 }, engine: 'mpv', currentKey: null, currentTitle: '', activeReceiver: null,
    receiverAdvanceId: null, receiverTargets: [{ id: 'lg-1', name: 'LG', status: 'online' }],
    SpritzEpisodeKey: require('../src/renderer/episode-key'),
    routeSource: (s, q, o) => calls.push(['open', s, o]),
    playOnReceiver: (r, o) => calls.push(['play', r.id, o]),
    soda: { player: { pause: () => calls.push(['pause']) } },
    toast: (t) => calls.push(['toast', t])
  };
  vm.createContext(withTvRequest(ctx));
  const j = src.indexOf('function tvFilmBusy(');
  vm.runInContext(src.slice(j, src.indexOf('\n}\n', j) + 2) + '\n' + body + '\nthis.carryOnFromTv = carryOnFromTv;', ctx);
  return { ctx, calls };
}

test('Resume opens the offered film and hands it to that TV at its place', () => {
  const { ctx, calls } = answer();
  ctx.carryOnFromTv({ receiverId: 'lg-1', key: 'magnet:?xt=urn:btih:abc#spritz-file=3', title: 'Show · S01E03', resume: true });
  assert.equal(ctx.receiverAdvanceId, 'lg-1');
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [['open', 'magnet:?xt=urn:btih:abc', { resume: true, fileIndex: 3 }]]);
});

test('Start over opens it from the beginning', () => {
  const { ctx, calls } = answer();
  ctx.carryOnFromTv({ receiverId: 'lg-1', key: '/films/F.mkv', title: 'F', resume: false });
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [['open', '/films/F.mkv', { fresh: true }]]);
});

test('the film the Mac already holds goes straight back, from where the Mac holds it', () => {
  const { ctx, calls } = answer();
  Object.assign(ctx, { currentKey: '/films/F.mkv', resumeReady: true, filmOpening: true }); // as an open film leaves them
  Object.assign(ctx.st, { loaded: true, currentTime: 2531 });
  ctx.carryOnFromTv({ receiverId: 'lg-1', key: '/films/F.mkv', title: 'F', resume: true });
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [['pause'], ['play', 'lg-1', { startSec: 2531 }]]);
  calls.length = 0;
  ctx.carryOnFromTv({ receiverId: 'lg-1', key: '/films/F.mkv', title: 'F', resume: false });
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [['pause'], ['play', 'lg-1', { startSec: 0 }]]);
});

test('a TV cannot take over a Mac that is busy', () => {
  let a = answer();
  Object.assign(a.ctx, { currentKey: '/other.mkv' }); a.ctx.st.paused = false;
  a.ctx.carryOnFromTv({ receiverId: 'lg-1', key: '/films/F.mkv', title: 'F', resume: true });
  assert.equal(a.calls.filter((c) => c[0] !== 'toast').length, 0, 'a film playing here is not replaced');
  a = answer();
  a.ctx.activeReceiver = { id: 'lg-2' };
  a.ctx.carryOnFromTv({ receiverId: 'lg-1', key: '/films/F.mkv', title: 'F', resume: true });
  assert.equal(a.calls.filter((c) => c[0] !== 'toast').length, 0, 'nor one already on a TV');
  a = answer();
  a.ctx.receiverTargets = [{ id: 'lg-1', status: 'offline' }];
  a.ctx.carryOnFromTv({ receiverId: 'lg-1', key: '/films/F.mkv', title: 'F', resume: true });
  assert.equal(a.calls.length, 0, 'a TV that is not connected gets nothing');
});

test('the Mac wires it: the service passes the request on, main answers with what it offered', () => {
  const svc = read('src/main/receiver-service.js');
  assert.match(svc, /h\.on\('carryon'/);
  const main = read('src/main/main.js');
  assert.match(main, /receivers\.on\('carryon'/);
  assert.match(main, /type: 'carryon', receiverId: e\.receiverId, key: chosen\.key/);
  const r = read('src/renderer/renderer.js');
  assert.match(r, /else if \(ev\.type === 'carryon'\) carryOnFromTv\(ev\);/);
  assert.match(r, /pendingFresh = opts && opts\.fresh \?/);
});
