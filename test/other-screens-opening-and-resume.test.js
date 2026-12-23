'use strict';
// Google Cast, DLNA and AirPlay, for two faults first fixed for the Spritz TV app (2026-12-23):
//  - a TV picked while a film was still opening was sent the film that had been open before (the main process sends
//    what mpv holds, and mpv gets a torrent or a site link only once it has one);
//  - an episode already begun, handed on to the TV the last one played on, started at 0:00, and the TV's first save
//    wrote over its place. The hand-over went as soon as a stream could be made, before the saved place was read.
// The hand-over now waits until the film has opened and its place is decided. The whole window runs; the test is mpv,
// the main process, the TVs and the viewer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macWindow } = require('./helpers/mac-window');

const LONG = 3000, CREDITS = 2800, PLACE = 1200, HOST = '10.0.0.5', DLNA = 'http://tv/d.xml';
const E1 = '/Show/Show.S01E01.mkv', E2 = '/Show/Show.S01E02.mkv', FOLDER = [E1, E2], MAGNET = 'magnet:?xt=urn:btih:abc&dn=Slow';
async function mac(over) {
  const m = macWindow(Object.assign({ 'history.recents': () => [], 'receiver.list': () => [], 'receiver.pending': () => [], 'credits.at': () => CREDITS,
    'fsSiblings': (p) => { const i = FOLDER.indexOf(p); return { dir: '/Show', files: FOLDER.map((f) => f.slice(6)), index: i, next: FOLDER[i + 1] || null }; } }, over));
  await m.settle();
  await m.emit('cast.onEvent', { type: 'devices', devices: [{ name: 'Cast TV', host: HOST }] });
  await m.emit('dlna.onEvent', { type: 'devices', devices: [{ name: 'Dlna TV', location: DLNA }] });
  return m;
}
const mpv = (m, name, value) => m.emit('player.onEvent', { type: 'property-change', name, value });
const castable = (m, on = true) => m.emit('airplay.onEvent', { type: 'castable', castable: on });
// mpv has opened what the window asked for; the main process withdrew the old film's stream when it was asked to.
async function loaded(m) { await m.settle(); await castable(m, false); await m.emit('player.onEvent', { type: 'file-loaded' }); await mpv(m, 'duration', LONG); await mpv(m, 'time-pos', 0); await mpv(m, 'pause', false); }
async function open(m, src) { m.run('routeSource(' + JSON.stringify(src) + ')'); await m.settle(); }
async function playing(src, over) { const m = await mac(over); await open(m, src); await loaded(m); await castable(m); return m; }
const pick = (m, name) => m.click(m.el('menu-cast').querySelectorAll('li.cast-dev').find((li) => li.textContent.includes(name)));
const torrentReady = async (m) => { await m.emit('torrent.onMetadata', { files: [{ index: 0, name: 'Slow.mkv', length: 1e9, playable: true }] }); await m.emit('torrent.onReady', { url: 'http://127.0.0.1:1/0' }); };
const message = (m) => m.el('toast').textContent;
const SCREENS = {
  'Google Cast': { row: 'Cast TV', sent: (m) => m.calls('cast.load'), to: HOST,
    start: (m) => m.emit('cast.onEvent', { type: 'started', host: HOST }), clock: (m, cur) => m.emit('cast.onEvent', { type: 'status', cur, dur: LONG }), left: (m) => m.emit('cast.onEvent', { type: 'stopped' }) },
  DLNA: { row: 'Dlna TV', sent: (m) => m.calls('dlna.load'), to: DLNA,
    start: (m) => m.emit('dlna.onEvent', { type: 'started', location: DLNA }), clock: (m, cur) => m.emit('dlna.onEvent', { type: 'status', cur, dur: LONG }), left: (m) => m.emit('dlna.onEvent', { type: 'stopped' }) }
};

const onward = async (m, c) => { await mpv(m, 'time-pos', 60); await c.start(m); await c.clock(m, CREDITS + 5); m.forget(); await m.click(m.el('cast-next')); await c.left(m); };
// ---- picked while a film is still opening
for (const [name, c] of Object.entries(SCREENS)) {
  test(name + ', picked while a torrent is still looking for its film: it gets that film once it has opened', async () => {
    const m = await playing('/Before.mkv'); await open(m, MAGNET); m.forget();
    await pick(m, c.row);
    assert.deepEqual(c.sent(m), [], 'nothing yet: mpv still has the film before');
    assert.equal(message(m), 'It will play on ' + c.row + ' as soon as it has opened');
    await castable(m); assert.deepEqual(c.sent(m), [], 'a stream for the film before is no reason to go');
    await torrentReady(m); assert.deepEqual(c.sent(m), [], 'asked for, but not open yet');
    await loaded(m); assert.deepEqual(c.sent(m), [[c.to]], 'open: it goes, as a pick made now would');
    assert.equal(message(m), ''); assert.equal(m.el('spinner').classList.contains('hidden'), false, 'and the Mac waits for the TV as after any pick');
    await castable(m); assert.deepEqual(c.sent(m), [[c.to]], 'once');
  });

  test(name + ', a film that is open goes at once, as before; a file that is still opening goes once it is open', async () => {
    const m = await playing('/Film.mkv'); m.forget(); await pick(m, c.row);
    assert.deepEqual(c.sent(m), [[c.to]]); assert.equal(message(m), '');
    const n = await playing('/Before.mkv'); await open(n, '/Film.mkv'); n.forget(); await pick(n, c.row);
    assert.deepEqual(c.sent(n), []); await loaded(n); assert.deepEqual(c.sent(n), [[c.to]]);
  });

  test(name + ', picked while a site link is still being looked up: not the film before', async () => {
    const m = await playing('/Before.mkv'); await open(m, 'https://www.youtube.com/watch?v=abcdefghijk'); m.forget(); await pick(m, c.row);
    assert.deepEqual(c.sent(m), []); await castable(m); assert.deepEqual(c.sent(m), []);
    await loaded(m); assert.deepEqual(c.sent(m), [[c.to]]);
  });

  test(name + ', a waiting pick is for that film only: Next before it opened, and nothing goes to the TV', async () => {
    const m = await playing('/Before.mkv'); await open(m, MAGNET); await pick(m, c.row); m.forget();
    m.run("routeSource('/Later.mkv', false, { autoNext: true })"); await loaded(m); await castable(m);
    assert.deepEqual(c.sent(m), []);
  });

  test(name + ', the next film goes on before the Mac\'s own player has opened it', async () => {
    const m = await playing(E1); await onward(m, c); await m.settle(); await castable(m, false); await castable(m);
    assert.deepEqual(c.sent(m), [[c.to]]);
  });

  test(name + ', stopped before it was ready: nothing goes to the TV, then or with a later film', async () => {
    const m = await playing('/Before.mkv'); await open(m, MAGNET); await pick(m, c.row); m.forget();
    m.run('stop()'); await m.settle(); await open(m, '/Later.mkv'); await loaded(m); await castable(m);
    assert.deepEqual(c.sent(m), []);
  });

  test(name + ', picked while it opens, a film with a saved place starts there', async () => {
    const m = await playing('/Before.mkv', { 'history.get': (k) => k === MAGNET ? { pos: PLACE, dur: LONG } : null });
    await open(m, MAGNET); m.forget(); await pick(m, c.row); await torrentReady(m); await loaded(m);
    assert.deepEqual(c.sent(m), [[c.to, PLACE]]);
    assert.deepEqual(m.calls('player.seek'), [[PLACE]], 'and the Mac is at the same place');
  });
}

test('a torrent that then fails to open leaves no TV waiting: the next film opened is not sent there', async () => {
  for (const c of Object.values(SCREENS)) {
    const m = await playing('/Before.mkv'); await open(m, MAGNET); await pick(m, c.row); m.forget();
    await torrentReady(m); await m.emit('player.onEvent', { type: 'end-file', reason: 2 }); await m.emit('player.onEvent', { type: 'end-file', reason: 4 });
    m.run("routeSource('/Later.mkv', false, { autoNext: true })"); await loaded(m); await castable(m);
    assert.deepEqual(c.sent(m), [], c.row);
  }
});

test('the last TV picked is the only one that gets it', async () => {
  const m = await playing('/Before.mkv'); await open(m, MAGNET); m.forget();
  await pick(m, 'Dlna TV'); await pick(m, 'Cast TV'); await torrentReady(m); await loaded(m); await castable(m);
  assert.deepEqual([m.calls('dlna.load'), m.calls('cast.load')], [[], [[HOST]]], 'two picks while it opens');
  const n = await playing('/Before.mkv'); await open(n, '/Film.mkv'); n.forget(); await pick(n, 'Dlna TV'); await loaded(n);
  await pick(n, 'Cast TV'); await castable(n);
  assert.deepEqual([n.calls('dlna.load'), n.calls('cast.load')], [[[DLNA]], [[HOST]]], 'one that went, then another by hand: no second DLNA load');
});

test('a torrent the VPN rule stops leaves no TV waiting', async () => {
  for (const c of Object.values(SCREENS)) {
    let answer; const asked = new Promise((done) => { answer = done; });
    const m = await playing('/Before.mkv', { 'vpnStatus': () => asked });
    m.run('settings.requireVpn = true'); await open(m, MAGNET); await pick(m, c.row); m.forget();
    answer({ active: false }); await m.settle(); assert.match(message(m), /Torrent blocked/);
    m.run("routeSource('/Later.mkv', false, { autoNext: true })"); await loaded(m); await castable(m);
    assert.deepEqual(c.sent(m), [], c.row);
  }
});

test('a Spritz TV picked after Google Cast, both while it opens: only the last one gets it', async () => {
  const TV = { id: 'lg', name: 'LG', status: 'online' };
  const m = await mac({ 'receiver.list': () => [TV], 'receiver.play': () => ({ ok: true, mediaId: 'm1' }), 'receiver.command': () => ({ ok: true }) });
  await m.emit('receiver.onEvent', { type: 'targets', targets: [TV] });
  await open(m, MAGNET); await pick(m, 'Cast TV'); await m.click(m.el('receiver-list').children.find((li) => li.textContent.includes('LG'))); m.forget();
  await torrentReady(m); await loaded(m); await castable(m);
  assert.deepEqual([m.calls('cast.load'), m.calls('receiver.play').map(([id]) => id)], [[], ['lg']]);
});

// ---- an episode already begun, handed on to the same TV
for (const [name, c] of Object.entries(SCREENS)) {
  test(name + ', Next episode to one already begun: the TV is sent its place', async () => {
    const m = await playing(E1, { 'history.get': (k) => k === E2 ? { pos: PLACE, dur: LONG } : null }); await onward(m, c);
    await loaded(m); await castable(m);
    assert.equal(m.run('currentKey'), E2);
    assert.deepEqual(c.sent(m), [[c.to, PLACE]]);
    assert.deepEqual(m.calls('player.seek'), [[PLACE]], 'the Mac is at the same place, for when it comes back');
    assert.equal(m.el('resume-btn').classList.contains('hidden'), true, 'no offer on a screen nobody is watching');
  });

  test(name + ', a stream that is ready before the saved place has been read: the hand-over waits for the place', async () => {
    let answer; const read = new Promise((done) => { answer = done; });
    const m = await playing(E1, { 'history.get': (k) => k === E2 ? read : null }); await onward(m, c);
    await loaded(m); await castable(m);
    assert.deepEqual(c.sent(m), [], 'not before the place is known');
    answer({ pos: PLACE, dur: LONG }); await m.settle();
    assert.deepEqual(c.sent(m), [[c.to, PLACE]]);
  });

  test(name + ', the stream ready before the Mac has the film open: the place is read from what was saved', async () => {
    const m = await playing(E1, { 'history.get': (k) => k === E2 ? { pos: PLACE, dur: LONG } : null }); await onward(m, c);
    await m.settle(); await castable(m, false); await castable(m); await castable(m);
    assert.deepEqual(c.sent(m), [[c.to, PLACE]], 'once, with its place');
    m.forget(); m.run('stop()'); await m.settle();
    assert.deepEqual(m.calls('history.save').filter(([k]) => k === E2), [], 'stopped before the TV answers: the place it has is left alone');
  });

  test(name + ', handed on a second time: the place is read again, not remembered', async () => {
    let place = PLACE;
    const m = await playing(E1, { 'history.get': (k) => k === E2 ? { pos: place, dur: LONG } : null }); await onward(m, c); await m.settle(); await castable(m, false); await castable(m);
    assert.deepEqual(c.sent(m), [[c.to, PLACE]]); place = 2000;
    await open(m, E1); await loaded(m); await castable(m); await onward(m, c); await m.settle(); await castable(m, false); await castable(m);
    assert.deepEqual(c.sent(m), [[c.to, 2000]]);
  });

  test(name + ', the film comes back from the TV further on: the Mac is not thrown back, and it offers Resume as any film does', async () => {
    const m = await playing(E1, { 'history.get': (k) => k === E2 ? { pos: PLACE, dur: LONG } : null }); await onward(m, c); await m.settle(); await castable(m, false); await castable(m);
    await c.start(m); await c.clock(m, 2000); m.forget(); await c.left(m);
    await m.emit('player.onEvent', { type: 'file-loaded' }); await mpv(m, 'duration', LONG); await mpv(m, 'time-pos', 2000); // the main process opens it again where the TV was
    assert.deepEqual(m.calls('player.seek'), [], 'no seek back to the old place');
  });

  test(name + ', the viewer moves the film on the Mac before the stream is ready: the TV is not told the old place', async () => {
    const m = await playing(E1, { 'history.get': (k) => k === E2 ? { pos: PLACE, dur: LONG } : null }); await onward(m, c);
    await loaded(m); await mpv(m, 'time-pos', 300); await castable(m);
    assert.deepEqual(c.sent(m), [[c.to]], 'the main process reads mpv, which is at 5:00');
  });

  test(name + ', an episode that is new, over, or barely begun starts from the beginning, as before', async () => {
    for (const entry of [null, { pos: 2800, dur: LONG, finished: 'known' }, { pos: 2750, dur: LONG, finished: 'guess' }, { pos: 12, dur: LONG }, { pos: LONG - 10, dur: LONG }]) {
      const m = await playing(E1, { 'history.get': (k) => k === E2 ? entry : null }); await onward(m, c);
      await loaded(m); await castable(m);
      assert.deepEqual([c.sent(m), m.calls('player.seek')], [[[c.to]], []], JSON.stringify(entry));
    }
  });
}

test('AirPlay, Next episode to one already begun: the Mac goes to its place before the TV takes it', async () => {
  const m = await playing(E1, { 'history.get': (k) => k === E2 ? { pos: PLACE, dur: LONG } : null });
  await mpv(m, 'time-pos', 60); await m.emit('airplay.onEvent', { type: 'external', active: true }); await m.emit('airplay.onEvent', { type: 'time', cur: CREDITS + 5, dur: LONG });
  m.forget(); await m.click(m.el('cast-next')); await m.emit('airplay.onEvent', { type: 'external', active: false });
  await m.settle(); await m.emit('player.onEvent', { type: 'file-loaded' }); await mpv(m, 'duration', LONG); await castable(m);
  const order = m.log.map((c) => c[0]).filter((n) => n === 'player.seek' || n === 'airplay.rejoin');
  assert.deepEqual(order, ['player.seek', 'airplay.rejoin']); assert.deepEqual(m.calls('player.seek'), [[PLACE]]);
});

const onAirplay = async (entry) => {
  const m = await playing(E1, { 'history.get': (k) => k === E2 ? entry : null });
  await mpv(m, 'time-pos', 60); await m.emit('airplay.onEvent', { type: 'external', active: true }); await m.emit('airplay.onEvent', { type: 'time', cur: CREDITS + 5, dur: LONG });
  m.forget(); await m.click(m.el('cast-next')); await m.emit('airplay.onEvent', { type: 'external', active: false }); await m.settle();
  return m;
};
const order = (m) => m.log.map((c) => c[0]).filter((n) => n === 'player.seek' || n === 'airplay.rejoin');
test('AirPlay, the stream ready first, an episode already begun: it waits until the Mac has gone to the place', async () => {
  const m = await onAirplay({ pos: PLACE, dur: LONG }); await castable(m, false); await castable(m);
  assert.deepEqual(order(m), [], 'AirPlay starts where mpv is, and mpv is not there yet');
  await m.emit('player.onEvent', { type: 'file-loaded' }); await mpv(m, 'duration', LONG);
  assert.deepEqual(order(m), ['player.seek', 'airplay.rejoin']);
});
test('AirPlay, the stream ready first, nothing to resume: it goes on at once, before the Mac has it open', async () => {
  const m = await onAirplay(null); await castable(m, false); await castable(m);
  assert.deepEqual(order(m), ['airplay.rejoin']);
});

// ---- found by the re-check, 2026-12-23
for (const [name, c] of Object.entries(SCREENS)) {
  test(name + ', a pack\'s next episode: a stream that can be made before the torrent has it ready is the old episode\'s', async () => {
    const m = await mac(); await open(m, MAGNET);
    await m.emit('torrent.onMetadata', { files: [0, 1].map((index) => ({ index, name: 'Show.S01E0' + (index + 1) + '.mkv', length: 1e9, playable: true })) });
    m.run('selectTorrentFile(0)'); await m.emit('torrent.onReady', { url: 'http://127.0.0.1:1/0' }); await loaded(m); await castable(m);
    await mpv(m, 'time-pos', 60); await c.start(m); await c.clock(m, CREDITS + 5); m.forget(); await m.click(m.el('cast-next')); await c.left(m);
    await castable(m); assert.deepEqual(c.sent(m), [], 'the torrent has not handed the next file to the main process yet');
    await m.emit('torrent.onReady', { url: 'http://127.0.0.1:1/1' }); await castable(m, false); await castable(m);
    assert.deepEqual(c.sent(m), [[c.to]]);
  });

  test(name + ', repeat one: the episode starts again from its beginning, not from the place it had', async () => {
    let entry = { pos: PLACE, dur: LONG };
    const m = await mac({ 'history.get': (k) => k === E2 ? entry : null, 'history.remove': () => { entry = null; }, 'history.save': (k, pos, dur) => { if (k === E2) entry = { pos, dur }; } });
    m.run("settings.repeat = 'one'; enqueue([" + JSON.stringify(E2) + "])"); await loaded(m); await castable(m);
    await m.click(m.el('resume-btn')); await mpv(m, 'time-pos', PLACE + 1); // resumed on the Mac, then sent to the TV
    await pick(m, c.row); await c.start(m); await c.clock(m, LONG - 2); m.forget();
    await m.emit(name === 'DLNA' ? 'dlna.onEvent' : 'cast.onEvent', name === 'DLNA' ? { type: 'ended', location: DLNA } : { type: 'ended' });
    await c.left(m); await loaded(m); await castable(m);
    assert.equal(entry, null, 'the finished film is not written back as it is left');
    assert.deepEqual(c.sent(m), [[c.to]], 'and the TV is told no place');
  });
}

test('a film already on another TV, which the Mac\'s player never opened, moves at once when a TV is picked', async () => {
  const TV = { id: 'lg', name: 'LG', status: 'online' };
  const m = await mac({ 'receiver.list': () => [TV], 'receiver.play': () => ({ ok: true, mediaId: 'm1' }), 'receiver.command': () => ({ ok: true }) });
  await m.emit('receiver.onEvent', { type: 'targets', targets: [TV] });
  await open(m, E1); await loaded(m); await castable(m); await onward(m, SCREENS['Google Cast']); await m.settle(); await castable(m, false); await castable(m);
  await SCREENS['Google Cast'].start(m); await SCREENS['Google Cast'].clock(m, 30); m.forget(); // the next episode is on Google Cast; mpv never opened it
  await pick(m, 'Dlna TV'); assert.deepEqual(m.calls('dlna.load'), [[DLNA]], 'DLNA row');
  await m.click(m.el('receiver-list').children.find((li) => li.textContent.includes('LG'))); assert.deepEqual(m.calls('receiver.play').map(([id]) => id), ['lg'], 'Spritz TV row');
});

