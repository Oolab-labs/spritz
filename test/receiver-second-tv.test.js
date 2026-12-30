'use strict';
// A film plays on one Spritz TV and another is picked in the cast menu. The window went over to the second one without a
// word to the first, which played on with nothing on the Mac able to stop it, and the second began where the first cast
// had begun. The film moves, as it does between two Google Cast devices: the old TV is let go at the pick.
// The whole window runs, with main.js's own code for Spritz TVs behind it. The test is mpv, the two TVs and the viewer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm'), { EventEmitter } = require('events');
const { macWindow } = require('./helpers/mac-window');
const source = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

const LONG = 3000, HERE = 60, THERE = 500; // where the film was on the Mac when it went to the den, and where the den has got to

// told: what the two TVs were sent, in order. streams: what each cast is served from.
function mac() {
  const handlers = {}, told = [], streams = [], tvs = { den: { name: 'Den', film: null, playback: null }, lounge: { name: 'Lounge', film: null, playback: null } };
  // mpv's own place, which follows a seek only once mpv says so; the TV that takes no film; how a stream is handed over.
  let mpvAt = 0, refuses = null, prepared = null;
  const list = () => Object.keys(tvs).map((id) => ({ id, name: tvs[id].name, status: 'online', playback: tvs[id].playback }));
  const svc = Object.assign(new EventEmitter(), { start() {}, targets: list, profile: () => ({}), subtitleSelection: () => 'off', announceLast() {},
    play(id, plan) { if (refuses === id) return { ok: false, why: 'receiver is not connected' }; told.push([id, 'load', plan.startSec]); tvs[id].film = plan.mediaId; return { ok: true }; },
    command(id, what) { if (['play', 'pause', 'stop', 'seek'].includes(what)) told.push([id, what]); return { ok: true }; } });
  const ctx = {
    console: { log() {}, error() {} }, process: { env: {} }, setTimeout: () => ({ unref() {} }), clearTimeout() {}, path,
    ipcMain: { on: (n, f) => { handlers[n] = f; }, handle: (n, f) => { handlers[n] = f; } },
    require: (n) => n === './lanserver' ? () => { const t = { open: true, teardown() { t.open = false; }, vodEpoch: () => null, airplayMediaPlaylist: () => '' }; streams.push(t); return t; }
      : require(n.startsWith('./') ? path.join(__dirname, '../src/main', n) : n),
    lan: { retireReceiverHls() {}, holdReadyAirplayPrep: () => () => {}, vodLogical: null }, castEngine: 'mpv', mpvLastUrl: '/Film.mkv', lastAvTime: 0, castResolveRetry: null,
    createReceiverService: () => svc, computerName: () => Promise.resolve('Mac'), app: { getPath: () => '/tmp' }, receivers: null,
    mpvAddon: { setProperty() {} }, mpvPos: () => mpvAt, recordErr() {}, applyStreamCache() {}, externalSubs: [], receiverTitle: (f) => f, subLanguage: { pick: () => 'off' }, subDelayFor: () => 0,
    macAudioOrdinal: () => null, receiverSourceWaiting: () => false, presentTargets: (l) => l, lastStore: { forget() {} },
    resolveCastable: (src, cb) => { prepared = cb; return () => {}; },
    send: (channel, ev) => { if (channel === 'receiver-event') m.emit('receiver.onEvent', JSON.parse(JSON.stringify(ev))); }
  };
  vm.createContext(ctx);
  vm.runInContext(slice('  // The episode a TV is leaving, kept playable', '  // Default receiver profile for the PRE-RESOLVED') + slice("  ipcMain.handle('receiver:forget'", "  ipcMain.on('dlna:discover'") +
    slice('  // Where the film is: on the Spritz TV', '  function setCastable(') + slice('  function receiverTransportFor() {', '  function validReceiverTransport(') + slice('  function playToReceiver(', '  function switchReceiverAudio(') +
    slice('  function startReceivers() {', '  app.whenReady()') + '\nstartReceivers();', ctx);
  const m = macWindow({
    'history.recents': () => [], 'credits.at': () => null, 'receiver.pending': () => [], 'receiver.list': list,
    'receiver.command': (receiverId, command, arg) => handlers['receiver:command'](null, { receiverId, command, arg }),
    'receiver.play': (receiverId, opts) => handlers['receiver:play'](null, { receiverId, ...opts })
  });
  const tell = async () => { svc.emit('targets', list()); await m.settle(); };
  return Object.assign(m, { told, streams, svc,
    // The stream for the TV last picked is ready, or that TV takes no film.
    ready: async () => { prepared('http://mac/film.m3u8', [], { audio: [] }); await m.settle(); },
    refuse: (id) => { refuses = id; },
    pick: (name) => m.click(m.el('receiver-list').children.find((li) => li.textContent.includes(name))),
    mpv: async (name, value) => { if (name === 'time-pos') mpvAt = value; await m.emit('player.onEvent', { type: 'property-change', name, value }); },
    plays: async (id, currentTime, paused = false) => {
      const film = tvs[id].film; tvs[id].playback = { mediaId: film, epoch: null, state: paused ? 'paused' : 'playing', paused, currentTime, durationSec: LONG };
      await tell(); svc.emit('position', { receiverId: id, mediaId: film, epoch: null, currentTime, durationSec: LONG, paused }); await m.settle();
    },
    // As the service passes on a TV that holds nothing any more.
    empties: async (id) => { tvs[id].playback = { mediaId: null, epoch: null, state: 'idle', currentTime: null }; svc.emit('playback-stopped', { receiverId: id }); await tell(); },
    fails: async (id) => { const mediaId = tvs[id].film; tvs[id].playback = { mediaId: null, epoch: null, state: 'idle', currentTime: null }; await tell();
      svc.emit('playback-error', { receiverId: id, mediaId, epoch: null, code: '4', message: 'Format error', fatal: true }); await m.settle(); }
  });
}
const up = (m, id) => !m.el(id).classList.contains('hidden');
// What the viewer sees on the Mac, and which TV its controls go to.
const shown = (m) => ({
  casting: up(m, 'casting-overlay') ? m.el('casting-overlay').querySelector('.cast-text').textContent : null,
  controls: m.run('engine') === 'receiver' ? m.run('activeReceiver.id') : 'this Mac', paused: m.run('st.paused'), at: Math.round(m.run('st.currentTime')),
  button: m.run("castBtn.classList.contains('casting')") ? 'lit' : 'plain', icon: m.run("icPlay.classList.contains('hidden')") ? 'pause' : 'play',
  scrubber: !m.el('seek').disabled, note: up(m, 'handback') ? m.el('handback-text').textContent : null, message: m.el('toast').textContent || null, player: up(m, 'player')
});
const ON_LOUNGE = { casting: 'Playing on Lounge', controls: 'lounge', paused: false, at: THERE, button: 'lit', icon: 'pause', scrubber: true, note: null, message: null, player: true };
const WAITING = { casting: null, controls: 'this Mac', paused: true, at: THERE, button: 'plain', icon: 'play', scrubber: true, note: null, message: 'Getting Lounge ready…', player: true }; // the wait is explained (test/tv-getting-ready-words.test.js)

async function open() {
  const m = mac(); await m.settle(); m.run("routeSource('/Film.mkv')"); await m.settle();
  await m.emit('player.onEvent', { type: 'file-loaded' });
  await m.mpv('track-list', JSON.stringify([{ type: 'audio', id: 1, lang: 'en', selected: true }, { type: 'audio', id: 2, lang: 'fr' }]));
  for (const [name, value] of [['duration', LONG], ['seekable', true], ['time-pos', HERE], ['pause', false]]) await m.mpv(name, value);
  m.forget(); return m;
}
async function onDen() { const m = await open(); await m.pick('Den'); await m.ready(); await m.plays('den', THERE); m.told.length = 0; m.forget(); return m; }

test('the film moves: the first TV is stopped at the pick, and the second plays it from the same place', async () => {
  const m = await onDen(); await m.pick('Lounge');
  assert.deepEqual(m.told, [['den', 'stop']]);
  assert.deepEqual(m.streams.map((t) => t.open), [false, true]);
  await m.ready(); await m.plays('lounge', THERE);
  assert.deepEqual(m.told, [['den', 'stop'], ['lounge', 'load', THERE]]);
  assert.deepEqual(shown(m), ON_LOUNGE);
  assert.deepEqual(m.streams.map((t) => t.open), [false, true]);
  m.told.length = 0; await m.click(m.el('playpause')); await m.click(m.el('stop'));
  assert.deepEqual(m.told, [['lounge', 'pause'], ['lounge', 'stop']], 'the controls are the second one\'s');
});

test('while the second TV gets ready the film waits on the Mac, at its place, with the Mac\'s own menus', async () => {
  const m = await onDen(); await m.pick('Lounge');
  assert.deepEqual(shown(m), WAITING);
  assert.deepEqual(m.calls('player.seek'), [[THERE]]);
  assert.deepEqual(m.el('menu-audio').querySelectorAll('li').map((li) => li.dataset.track), ['1', '2']);
});

const late = {
  'still playing': (m) => m.plays('den', THERE + 2),
  'paused': (m) => m.plays('den', THERE + 2, true),
  'stopped': (m) => m.empties('den'),
  'its player failing on the closed stream': (m) => m.fails('den'),
  'an audio change that came to nothing': (m) => m.svc.emit('track-request-error', { receiverId: 'den', why: 'Audio selection superseded' }),
  'its app closed': (m) => m.svc.emit('playback-stopped', { receiverId: 'den', closed: true }),
  'gone from the network for good': (m) => m.svc.emit('playback-stopped', { receiverId: 'den', closed: true, lost: true }),
  'left Spritz': (m) => m.svc.emit('away', { receiverId: 'den', hidden: true }),
  'asking for the next episode': (m) => m.svc.emit('episode', { receiverId: 'den', dir: 'next', go: true })
};
for (const [what, say] of Object.entries(late)) {
  test('late news from the first TV changes nothing here: ' + what, async () => {
    const m = await onDen(); await m.pick('Lounge');
    await say(m); await m.settle(); assert.deepEqual(shown(m), WAITING, 'while the second gets ready');
    await m.ready(); await m.plays('lounge', THERE); assert.deepEqual(shown(m), ON_LOUNGE);
    await say(m); await m.settle(); assert.deepEqual(shown(m), ON_LOUNGE, 'once it plays there');
    assert.deepEqual(m.told, [['den', 'stop'], ['lounge', 'load', THERE]]);
  });
}

test('the second TV failing is still said, and the film comes back', async () => {
  const m = await onDen(); await m.pick('Lounge'); await m.ready(); await m.plays('lounge', THERE + 40); await m.fails('lounge');
  assert.deepEqual([shown(m).controls, shown(m).at, shown(m).message], ['this Mac', THERE + 40, 'Receiver playback error: Format error']);
});

test('the second TV cannot take it: the film is here, paused at its place, and says so', async () => {
  const m = await onDen(); m.refuse('lounge'); await m.pick('Lounge'); await m.ready();
  assert.deepEqual(shown(m), { ...WAITING, note: 'The TV stopped. Paused here at 8:20.', message: 'receiver is not connected' });
  assert.deepEqual(m.calls('player.seek').pop(), [THERE]);
  m.forget(); await m.click(m.el('handback-play')); assert.equal(m.calls('player.play').length, 1);
});

test('played on here while the second TV got ready, which then could not take it: it plays on', async () => {
  const m = await onDen(); m.refuse('lounge'); await m.pick('Lounge');
  await m.click(m.el('playpause')); await m.mpv('pause', false); await m.mpv('time-pos', THERE + 9); m.forget();
  await m.ready();
  assert.deepEqual(shown(m), { ...WAITING, paused: false, icon: 'pause', at: THERE + 9, message: 'receiver is not connected' });
  assert.deepEqual([m.calls('player.pause'), m.calls('player.seek')], [[], []]);
});

test('picked before the first TV has said where it is: from where the film was here', async () => {
  const m = await open(); await m.pick('Den'); await m.ready(); m.told.length = 0;
  await m.pick('Lounge'); await m.ready();
  assert.deepEqual(m.told, [['den', 'stop'], ['lounge', 'load', HERE]]);
});

test('the TV already playing, picked again, is not told to stop, and is asked as before', async () => {
  const m = await onDen(); await m.pick('Den');
  assert.deepEqual([shown(m).casting, m.told, m.calls('player.seek')], ['Playing on Den', [], []]);
  assert.deepEqual(m.calls('receiver.play'), [['den', null]]);
});

test('from the Mac\'s own player nothing is stopped or moved, and it plays here until the TV has it', async () => {
  const m = await open(); await m.pick('Lounge');
  assert.deepEqual([m.told, m.calls('player.seek'), m.calls('receiver.play'), shown(m).paused], [[], [], [['lounge', null]], false]);
});

test('from the Mac\'s own player, paused, to a TV that cannot take it: only that is said', async () => {
  const m = await open(); await m.mpv('pause', true); m.refuse('lounge'); await m.pick('Lounge'); await m.ready();
  assert.deepEqual([shown(m).note, shown(m).message, m.calls('player.seek')], [null, 'receiver is not connected', []]);
});

test('the film went from the first TV to a Google Cast device: the second starts where that has got to', async () => {
  const m = await onDen();
  await m.emit('cast.onEvent', { type: 'started', host: 'h' }); await m.emit('cast.onEvent', { type: 'status', cur: THERE + 400, dur: LONG }); m.forget();
  await m.pick('Lounge');
  assert.deepEqual(m.calls('receiver.play'), [['lounge', null]], 'main knows that place; the first TV\'s own is old');
});
