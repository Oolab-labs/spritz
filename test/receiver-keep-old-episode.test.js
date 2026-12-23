'use strict';
// Every episode change on the TV showed "Can't play" for 1.3 to 4 s before the new episode (logs 2026-12-21/22, X5).
// player:load closed the old episode's stream at once, and only then was the new one prepared. The old stream must go on
// answering until the new episode plays on the TV, and must close on every other ending.
// Runs main.js's own code: source admission, playToReceiver, the IPC handlers and the receiver events.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm'), { EventEmitter } = require('events');
const source = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function fixture() {
  const handlers = {}, sent = [], transports = [], timers = [];
  const svc = Object.assign(new EventEmitter(), { start() {}, played: [], commands: [], playOk: true,
    play(id, plan) { this.played.push(plan); return this.playOk ? { ok: true } : { ok: false, why: 'gone' }; },
    command(id, what, arg) { this.commands.push([what, arg]); return { ok: true }; },
    profile: () => ({}), subtitleSelection: () => 'off', announceLast() {}, revoke: () => ({ ok: true }) });
  const lan = { cancelActive() {}, teardown() {}, retireReceiverHls() {}, holdReadyAirplayPrep: () => () => {}, vodLogical: null };
  const ctx = {
    console: { log() {}, error() {} }, process: { env: {} }, setTimeout: (f, ms) => { const t = { f, ms, unref() {} }; timers.push(t); return t; }, clearTimeout: (t) => { if (t) t.dead = true; },
    ipcMain: { on: (n, f) => { handlers[n] = f; }, handle: (n, f) => { handlers[n] = f; } },
    require: (n) => n === './receiver-outgoing' ? { createOutgoing: (o) => require('../src/main/receiver-outgoing').createOutgoing({ ...o, setTimer: ctx.setTimeout, clearTimer: ctx.clearTimeout }) } : n === './lanserver' ? () => { const t = { closed: 0, teardown() { this.closed++; }, vodEpoch: () => null, airplayMediaPlaylist: () => '' }; transports.push(t); return t; }
      : require(n.startsWith('./') ? path.join(__dirname, '../src/main', n) : n),
    path, lan, castEngine: 'mpv', castMkv: null, apAddon: null, mpvLastUrl: null, lastAvTime: 0, lastCastPos: 0, castResolveRetry: null,
    engineLog: [], ENGINE_OK: { mpv: ['chromecast', 'dlna', 'airplay', 'pending'], chromecast: ['mpv'], dlna: ['mpv'], airplay: ['mpv'], pending: ['mpv', 'airplay'] },
    createReceiverService: () => svc, computerName: () => Promise.resolve('Mac'), app: { getPath: () => '/tmp' },
    mpvAddon: { command() {}, setProperty() {}, playerStat: () => ({}) }, mpvGuard: { allowCommand: () => true }, mpvPos: () => 0,
    torrent: { cancel() {} }, cast: { stop() {} }, dlna: { stop() {} }, cancelResolvers() {}, recordErr() {}, setCastable() {}, cancelDrop() {}, stopDlnaPoll() {},
    isTorrentSource: () => false, isCasting: () => false, torrentCancelDeferred: false, applyHttpHeaders() {}, applyStreamCache() {}, loadOpts: () => '', seekHold: { clear() {} },
    externalSubs: [], receiverTitle: (s) => s, subLanguage: { pick: () => 'off' }, subDelayFor: () => 0, macAudioOrdinal: () => null, receiverSourceWaiting: () => false, presentTargets: (l) => l, send: (ch, e) => sent.push([ch, e]),
    lastStore: { forget() {} }, startReceiversOnce: null, receivers: null, mainWindow: null, history: { flush() {} }, resolveStream() {}, resolveAirplayUrl() {}, Notification: null
  };
  // The new film's stream: ready when the test says so. The AirPlay preparation (no `caps` owner) is never answered.
  ctx.resolveCastable = (src, cb, ...rest) => { if (rest.length) ctx.prepared = cb; return () => {}; };
  vm.createContext(ctx);
  vm.runInContext(
    slice('  // The episode a TV is leaving, kept playable', '  // Default receiver profile for the PRE-RESOLVED') +
    slice('  function setEngine(next, reason) {', '\n  }\n') + '\n  }\n' +
    slice("  ipcMain.handle('receiver:forget'", "  ipcMain.on('dlna:discover'") +
    slice('  // Where the film is: on the Spritz TV', '  function setCastable(') + slice('  function receiverTransportFor() {', '  function validReceiverTransport(') +
    slice('  function playToReceiver(', '  function switchReceiverAudio(') +
    slice('  function startReceivers() {', '  app.whenReady()') +
    slice('  function endCastsForNewSource(', '\n  // ---- player control input') +
    slice("  ipcMain.on('player:load'", "  ipcMain.on('player:setProperty'") +
    slice("  ipcMain.on('player:command'", "  ipcMain.handle('player:stat'") +
    '\nthis.plan = () => receiverPlan; this.engine = setEngine; this.quit = () => invalidateLoad(); this.start = startReceivers;', ctx);
  ctx.start();
  const load = (url, forReceiver) => handlers['player:load'](null, { url, forReceiver });
  const play = (id = 'tv') => handlers['receiver:play'](null, { receiverId: id, startSec: 0 });
  const ready = () => ctx.prepared('http://mac/new.m3u8', [], { audio: [] });
  const position = (mediaId, t = 1) => svc.emit('position', { receiverId: 'tv', mediaId, epoch: null, currentTime: t, paused: false });
  return { ctx, svc, sent, handlers, transports, timers, load, play, ready, position };
}
// Episode 4 plays on the TV; episode 5 has been picked there and opened on the Mac.
async function switching() {
  const f = fixture();
  f.load('/e4.mkv'); const p = f.play(); f.ready(); const first = await p; assert.equal(first.ok, true, first.why);
  f.e4 = f.ctx.plan().mediaId; f.position(f.e4, 300);
  assert.equal(f.transports[0].closed, 0);
  f.load('/e5.mkv', 'tv');
  return f;
}
const old = (f) => f.transports[0].closed;

test('the old episode keeps its stream until the new one plays on the TV', async () => {
  const f = await switching();
  assert.equal(old(f), 0, 'opening the next episode on the Mac must not close what the TV is reading');
  assert.equal(f.ctx.plan(), null, 'but nothing may steer it any more');
  const p = f.play(); assert.equal(old(f), 0, 'nor preparing the new one');
  f.ready(); assert.equal((await p).ok, true); assert.equal(old(f), 0, 'nor sending it');
  f.position(f.e4, 305); assert.equal(old(f), 0, 'a late report from the old film is not the new one');
  f.position(f.ctx.plan().mediaId, 0.5);
  assert.equal(old(f), 1, 'closed once the TV reports the new film');
  assert.equal(f.transports[1].closed, 0);
});

test('a plain open, not for that TV, still closes it at once', async () => {
  const f = fixture(); f.load('/e4.mkv'); const p = f.play(); f.ready(); await p;
  f.load('/other.mkv'); assert.equal(old(f), 1);
  const g = fixture(); g.load('/e4.mkv'); const q = g.play(); g.ready(); await q;
  g.load('/other.mkv', 'another-tv'); assert.equal(old(g), 1);
});

const endings = {
  'opening something else': (f) => f.load('/other.mkv'),
  'Stop on the TV': (f) => f.svc.emit('playback-stopped', { receiverId: 'tv', mediaId: f.e4 }),
  'the TV being lost': (f) => f.svc.emit('playback-stopped', { receiverId: 'tv', mediaId: f.e4, closed: true, lost: true }),
  'Stop from the Mac, and Cancel while preparing': (f) => f.handlers['receiver:command'](null, { receiverId: 'tv', command: 'stop' }),
  'Stop in the player, and Cancel while opening': (f) => f.handlers['player:command'](null, { args: ['stop'] }),
  'the window telling the TV it failed': (f) => f.handlers['receiver:command'](null, { receiverId: 'tv', command: 'answer', arg: { request: 'episodes', state: 'failed', reason: 'open' } }),
  'the window letting the TV go': (f) => f.handlers['receiver:command'](null, { receiverId: 'tv', command: 'let-go' }),
  'removing the TV': (f) => f.handlers['receiver:forget'](null, { receiverId: 'tv' }),
  'casting to a Chromecast': (f) => f.ctx.engine('chromecast'),
  'casting to another TV': (f) => { f.play('tv2'); },
  'the TV giving up on it': (f) => f.svc.emit('playback-error', { receiverId: 'tv', mediaId: f.e4, epoch: null, fatal: true }),
  'quitting': (f) => f.ctx.quit(),
  'the time limit': (f) => f.timers.filter((t) => !t.dead && t.ms >= 120000).forEach((t) => t.f())
};
for (const [name, end] of Object.entries(endings)) {
  test('the old stream closes on ' + name, async () => {
    const f = await switching();
    assert.equal(old(f), 0);
    end(f);
    assert.equal(old(f), 1);
  });
}

test('a new episode that cannot be prepared, or sent, closes the old one', async () => {
  const f = await switching(); const p = f.play(); f.ctx.prepared(null);
  assert.equal((await p).ok, false); assert.equal(old(f), 1);
  const g = await switching(); g.svc.playOk = false; const q = g.play(); g.ready();
  assert.equal((await q).ok, false); assert.equal(old(g), 1);
});

test('asking again for the same TV does not close it; the TV failing on the new film does', async () => {
  const f = await switching(); const a = f.play(), b = f.play();
  assert.equal((await a).ok, false, 'superseded'); assert.equal(old(f), 0);
  f.ready(); await b; assert.equal(old(f), 0);
  f.svc.emit('playback-error', { receiverId: 'tv', mediaId: f.ctx.plan().mediaId, epoch: null, fatal: true });
  assert.equal(old(f), 1);
});

test('"working" and other commands leave it alone', async () => {
  const f = await switching();
  f.handlers['receiver:command'](null, { receiverId: 'tv', command: 'answer', arg: { request: 'episodes', state: 'working', stage: 'preparing' } });
  f.handlers['player:command'](null, { args: ['seek', 0] });
  assert.equal(old(f), 0);
});

// The window: it knows which open is an episode change on a TV, and says so.
const { mac, settle } = require('./helpers/renderer-mac');
const E4 = '/tv/Show.S01E04.mkv', E5 = '/tv/Show.S01E05.mkv';

test('the window names the TV only when the file it opens is going there', async () => {
  const m = mac(null);
  m.vars.routeSource(E4); assert.equal(m.handOffs[0], undefined, 'a file opened on the Mac');
  m.vars.receiverAdvanceId = 'lg';
  m.vars.routeSource(E5, false, { autoNext: true }); assert.equal(m.handOffs[1], 'lg', 'the next episode for that TV');
  m.vars.routeSource(E4); assert.equal(m.handOffs[2], undefined, 'something else opened by hand cancels it');
  m.vars.receiverAdvanceId = 'stopped-on-tv';
  m.vars.routeSource(E5, false, { autoNext: true }); assert.equal(m.handOffs[3], undefined, 'Stop was pressed there meanwhile');
});

test('the TV went away while the episode opened: main is told to let it go', async () => {
  const m = mac(null);
  m.vars.receiverAdvanceId = 'lg'; m.vars.routeSource(E5, false, { autoNext: true });
  m.vars.receiverTargets = [{ id: 'lg', name: 'LG', status: 'offline' }];
  m.loaded(); await settle();
  assert.deepEqual(m.plays, []);
  assert.ok(m.commands.some((c) => c[0] === 'lg' && c[1] === 'let-go'));
});

test('a season pack hands over the same way, and the preload passes it on', () => {
  const r = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
  const calls = [], on = {};
  const ctx = { torrentActive: true, mpvLive: true, replacingLive: false, resetLangPrefForNewFile() {}, handOffTo: () => 'lg', currentKey: 'pack#5',
    soda: { torrent: { onReady: (f) => { on.ready = f; } }, player: { load: (u, o) => calls.push([u, o && o.forReceiver]) } } };
  vm.createContext(ctx);
  const a = r.indexOf('soda.torrent.onReady('); vm.runInContext(r.slice(a, r.indexOf('\n', a)), ctx);
  on.ready({ url: 'http://localhost/e5' });
  assert.deepEqual(calls, [['http://localhost/e5', 'lg']]);
  const sent = []; let api = null;
  const pre = fs.readFileSync(path.join(__dirname, '../src/preload/preload.js'), 'utf8');
  vm.runInNewContext(pre, { require: () => ({ contextBridge: { exposeInMainWorld: (n, o) => { api = o; } }, webUtils: {}, ipcRenderer: { send: (c, p) => sent.push([c, p.forReceiver]), on() {}, invoke() {} } }), window: {}, process: { platform: 'darwin', argv: [], env: {} }, console });
  api.player.load('u', { forReceiver: 'lg' }); api.player.openSite('u', { forReceiver: 'lg' });
  assert.deepEqual(sent, [['player:load', 'lg'], ['player:openSite', 'lg']]);
});
