'use strict';
// Resume on the TV while the Mac is still opening that same film (manual test 2026-12-21, 23:40). The Mac compared
// names only, took the film as one it held, and cast an address that answered 404. After a Stop on the Mac it did the
// same with nothing open at all. Now it waits for an opening film, and reopens one that is not open.
// Runs the renderer's own functions together; anything they touch that is not set here is an inert stub.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');

function fn(name) {
  const at = src.search(new RegExp('^(async )?function ' + name + '\\(', 'm'));
  assert.notEqual(at, -1, name);
  const line = src.slice(at, src.indexOf('\n', at));
  return /\}$/.test(line) ? line : src.slice(at, src.indexOf('\n}\n', at) + 2); // a one-line function, or a block
}
const stub = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : stub, apply: () => stub, set: () => true });
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); };
const FILM = '/films/F.mkv';

function mac(saved) {
  const plays = [], loads = [];
  let release = null, held = false;
  const vars = {
    currentKey: null, currentTitle: '', resumeReady: false, resumeFloor: 0, pendingResume: null, pendingFresh: null, filmOpening: false,
    engine: 'mpv', sourceIntent: 0, folderIntent: 0, playbackTargetIntent: 0, receiverSelection: 0, receiverAdvanceId: null,
    activeReceiver: null, torrentActive: false, torrentQueue: [], torrentIdx: -1, torrentBase: null, statsTimer: null,
    mpvLive: false, replacingLive: false, upNext: null, castWatchdog: null, skipSponsors: false, settings: {}, playQueue: [], qIndex: -1,
    detachedQueueSource: null, advancing: false, STOPPED_ON_TV: 'stopped-on-tv', undefined, document: stub, window: stub,
    st: { paused: true, ended: false, loaded: false, currentTime: 0, duration: 0, subDelay: 0, audioDelay: 0 },
    receiverTargets: [{ id: 'lg', name: 'LG', status: 'online' }],
    SpritzEpisodeKey: require('../src/renderer/episode-key'),
    isTorrentSrc: () => false, isPlaylistFile: () => false, youtubeId: () => null, isDirectMedia: () => true, receiverSubLang: async () => undefined,
    soda: new Proxy({
      history: new Proxy({ get: async () => { if (held) await new Promise((r) => { release = r; }); return saved; } }, { get: (t, k) => t[k] || stub }),
      player: new Proxy({ load: (s) => loads.push(s) }, { get: (t, k) => t[k] || stub }),
      receiver: new Proxy({ play: async (id, o) => { plays.push({ id, start: o && o.startSec, loaded: vars.st.loaded }); return { ok: true, mediaId: 'm' }; } }, { get: (t, k) => t[k] || stub })
    }, { get: (t, k) => t[k] || stub })
  };
  const scope = new Proxy(vars, {
    has: () => true,
    get: (t, k) => k === Symbol.unscopables ? undefined : k in t ? t[k] : k in globalThis ? globalThis[k] : stub,
    set: (t, k, v) => { t[k] = v; return true; }
  });
  for (const n of ['subtitleOwner', 'ownsSubtitle', 'titleFromSrc', 'maybeOfferResume', 'open', 'stop', 'routeSource', 'dispatch', 'onEnded', 'showEnded',
    'carryOnFromTv', 'continueOnReceiver', 'playOnReceiver']) vars[n] = new Function('scope', 'with (scope) { return (' + fn(n) + '); }')(scope);
  return { vars, plays, loads, hold: () => { held = true; }, release: () => { held = false; release(); },
    loaded: () => { vars.st.duration = 1540; vars.dispatch({ type: 'file-loaded' }); },
    tv: (resume) => vars.carryOnFromTv({ receiverId: 'lg', key: FILM, title: 'F', resume }) };
}

test('Resume while the film is opening waits, then starts on the TV at the saved place', async () => {
  const m = mac({ pos: 466, dur: 1540 });
  m.vars.routeSource(FILM); // the viewer opened it on the Mac
  m.tv(true); await settle();
  assert.deepEqual(m.plays, [], 'nothing is sent before the film is open');
  assert.equal(m.loads.length, 1, 'and it is not opened a second time');
  m.loaded(); await settle();
  assert.deepEqual(m.plays, [{ id: 'lg', start: 466, loaded: true }]);
});

test('Start over while the film is opening starts on the TV at 0:00', async () => {
  const m = mac({ pos: 466, dur: 1540 });
  m.vars.routeSource(FILM);
  m.tv(false); await settle();
  m.loaded(); await settle();
  assert.deepEqual(m.plays, [{ id: 'lg', start: 0, loaded: true }]);
});

test('Resume between the film loading and its saved place being read is not lost', async () => {
  const m = mac({ pos: 466, dur: 1540 });
  m.vars.routeSource(FILM);
  m.hold(); m.loaded(); await settle();
  m.vars.st.paused = true; // paused by hand: a playing Mac is busy
  m.tv(true); m.release(); await settle();
  assert.deepEqual(m.plays, [{ id: 'lg', start: 466, loaded: true }]);
});

test('Resume after the film was stopped on the Mac opens it again', async () => {
  const m = mac({ pos: 466, dur: 1540 });
  m.vars.routeSource(FILM); m.loaded(); await settle();
  m.vars.stop();
  m.tv(true); await settle();
  assert.deepEqual(m.plays, [], 'nothing is open to send');
  assert.equal(m.loads.length, 2, 'the film is opened again');
  m.loaded(); await settle();
  assert.deepEqual(m.plays, [{ id: 'lg', start: 466, loaded: true }]);
});

test('Resume after the Mac stopped an open that never finished opens it again', async () => {
  const m = mac({ pos: 466, dur: 1540 });
  m.vars.routeSource(FILM); m.vars.stop();
  m.tv(true); await settle();
  assert.equal(m.loads.length, 2);
});

test('Resume after the film failed to open opens it again', async () => {
  const m = mac({ pos: 466, dur: 1540 });
  m.vars.routeSource(FILM); m.vars.dispatch({ type: 'end-file', reason: 4 });
  m.tv(true); await settle();
  assert.deepEqual(m.plays, []);
  assert.equal(m.loads.length, 2);
});

test('an open film goes straight back to the TV, as before', async () => {
  const m = mac(null);
  m.vars.routeSource(FILM); m.loaded(); await settle();
  Object.assign(m.vars.st, { paused: true, currentTime: 900 });
  m.tv(true); await settle();
  assert.deepEqual(m.plays, [{ id: 'lg', start: 900, loaded: true }]);
  assert.equal(m.loads.length, 1);
});
