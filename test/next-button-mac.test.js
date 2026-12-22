'use strict';
// The Next episode button on the Mac (mockup next-episode-button, approved 2026-12-22): in the player from the credits
// on, beside Stop casting on a cast, and handed to the Spritz TV app, which shows its own. The whole window runs; the
// test is mpv, the main process, the TVs and the viewer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macWindow } = require('./helpers/mac-window');

const LONG = 3000, CREDITS = 2800;
const E1 = '/Show/Show.S01E01.mkv', E2 = '/Show/Show.S01E02.mkv', E3 = '/Show/Show.S01E03.mkv', FOLDER = [E1, E2, E3];
const TV = { id: 'lg', name: 'LG', status: 'online' };

function mac(over) {
  return macWindow(Object.assign({
    'history.recents': () => [], 'receiver.list': () => [TV], 'receiver.pending': () => [], 'receiver.command': () => ({ ok: true }), 'receiver.play': () => ({ ok: true, mediaId: 'm1' }),
    'credits.at': () => CREDITS,
    'fsSiblings': (p) => { const i = FOLDER.indexOf(p); return { dir: '/Show', files: FOLDER.map((f) => f.slice(6)), index: i, next: FOLDER[i + 1] || null }; }
  }, over));
}
const mpv = (m, name, value) => m.emit('player.onEvent', { type: 'property-change', name, value });
const at = (m, sec) => mpv(m, 'time-pos', sec);
// mpv has opened what the window asked for: these events, in this order (mpv 0.4x, a replaced file and a slow one alike).
async function loaded(m, long = LONG) {
  await m.settle(); await m.emit('player.onEvent', { type: 'file-loaded' }); await mpv(m, 'duration', long); await mpv(m, 'time-pos', 0); await mpv(m, 'pause', false);
}
async function playing(src = E1, over) { const m = mac(over); await m.settle(); m.run('routeSource(' + JSON.stringify(src) + ')'); await loaded(m); return m; }
async function queue(list, over) { const m = mac(over); await m.settle(); m.run('enqueue(' + JSON.stringify(list) + ')'); await loaded(m); return m; }
const PACK = [{ index: 4, name: 'Show.S02E01.mkv' }, { index: 9, name: 'Show.S02E02.mkv' }];
async function pack(over) {
  const m = mac(over); await m.settle(); m.run("routeSource('magnet:?xt=urn:btih:abc&dn=Show')"); await m.settle();
  await m.emit('torrent.onMetadata', { files: PACK.map((f) => ({ ...f, length: 1e9, playable: true })) });
  m.run('selectTorrentFile(4)'); await m.emit('torrent.onReady', { url: 'http://127.0.0.1:1/4' }); await loaded(m);
  return m;
}
const up = (m) => !m.el('nextep').classList.contains('hidden');
const upCast = (m) => !m.el('cast-next').classList.contains('hidden') && !m.el('casting-overlay').classList.contains('hidden');
const opened = (m) => m.calls('player.load').map(([src]) => src);
const press = (m) => m.click(m.el('nextep-go'));

test('it comes up in the player when the credits start, and goes when you go back', async () => {
  const m = await playing();
  await at(m, CREDITS - 1); assert.equal(up(m), false);
  await at(m, CREDITS + 1); assert.equal(up(m), true);
  assert.equal(m.el('nextep-w').textContent, 'Next episode');
  await mpv(m, 'pause', true); assert.equal(up(m), true, 'paused: it stays');
  await at(m, 1000); assert.equal(up(m), false);
});

test('credits not found: the last minute; found while it plays: from then on', async () => {
  let found = null;
  const m = await playing(E1, { 'credits.at': (key, dur, title) => { assert.deepEqual([key, dur, title], [E1, LONG, 'Show.S01E01']); return found; } });
  await at(m, CREDITS + 100); assert.equal(up(m), false);
  await at(m, LONG - 59); assert.equal(up(m), true);
  await at(m, CREDITS + 50); assert.equal(up(m), false);
  found = CREDITS; await m.emit('credits.onFound', {});
  assert.equal(up(m), true, 'at once: the credits are already rolling');
});

test('a press plays the next episode, and this one is kept at its place in the credits', async () => {
  const m = await playing(); await at(m, CREDITS + 5); m.forget();
  await press(m);
  assert.deepEqual(opened(m), [E2]);
  assert.deepEqual(m.calls('history.save').map(([src, pos]) => [src, pos]), [[E1, CREDITS + 5]]);
  assert.equal(up(m), false);
  await loaded(m); await at(m, 10); assert.equal(up(m), false, 'the next one has just begun');
});

test('a season pack goes on inside the torrent', async () => {
  const m = await pack(); await at(m, CREDITS + 5); assert.equal(up(m), true); m.forget();
  await press(m);
  assert.deepEqual(m.calls('torrent.selectFile').map((a) => a[0]), [9]);
});

test('in a queue it says Play next, and follows the queue as it is when pressed', async () => {
  const m = await queue(['/a.mkv', '/b.mkv', '/c.mkv']); await at(m, CREDITS + 5);
  assert.deepEqual([up(m), m.el('nextep-w').textContent], [true, 'Play next']);
  m.run('removeQueueItem(1); syncNavButtons()'); await m.settle(); m.forget();
  await press(m);
  assert.deepEqual(opened(m), ['/c.mkv']);
});

test('nothing follows: no button', async () => {
  const last = await playing(E3); await at(last, LONG - 5); assert.equal(up(last), false, 'the last episode');
  const film = await playing('https://x.test/film.mp4'); await at(film, LONG - 5); assert.equal(up(film), false, 'a single film');
  const loop = await queue(['/a.mkv', '/b.mkv']); loop.run("settings.repeat = 'one'"); loop.run('syncNavButtons()'); await loop.settle();
  await at(loop, LONG - 5); assert.equal(up(loop), false, 'on repeat it is the same film again');
  const gone = await queue(['/a.mkv', 'https://x.test/b.mp4'], { 'fsSiblings': () => null }); await at(gone, LONG - 5); assert.equal(up(gone), true);
  gone.run('removeQueueItem(1); syncNavButtons()'); await gone.settle(); assert.equal(up(gone), false, 'the queue ran out');
});

test('changing repeat or shuffle in the playlist menu is followed at once', async () => {
  const m = await queue(['/a.mkv', '/b.mkv'], { 'fsSiblings': () => null }); m.run('activateQueueItem(1)'); await loaded(m);
  await at(m, LONG - 5); assert.equal(up(m), false, 'the last in the queue');
  m.run("settings.repeat = 'off'"); await m.click(m.el('pl-repeat')); assert.equal(up(m), true, 'repeat all: the first one follows');
  await m.click(m.el('pl-repeat')); assert.equal(up(m), false, 'repeat one');
  await m.click(m.el('pl-repeat')); await m.click(m.el('pl-shuffle')); assert.equal(up(m), true, 'shuffle: any of the others');
});

test('something short: its last tenth', async () => {
  const m = mac({ 'credits.at': () => null }); await m.settle(); m.run('routeSource(' + JSON.stringify(E1) + ')'); await loaded(m, 300);
  await at(m, 269); assert.equal(up(m), false);
  await at(m, 271); assert.equal(up(m), true);
});

test('the next film has its own', async () => {
  const m = await playing(); await at(m, CREDITS + 5); await press(m); await loaded(m);
  assert.equal(up(m), false);
  await at(m, CREDITS + 5); assert.equal(up(m), true);
});

test('a slow folder: its answer about the last film does not count for this one, nor over another film', async () => {
  const asked = []; const slow = (p) => new Promise((r) => asked.push((next) => r({ next })));
  const m = mac({ fsSiblings: slow }); await m.settle();
  for (const f of [E1, E2]) { m.run('routeSource(' + JSON.stringify(f) + ')'); await loaded(m); }
  assert.equal(asked.length, 2); asked[1](E3); await m.settle(); asked[0](E2); await m.settle();
  await at(m, CREDITS + 5); assert.equal(up(m), true);
  m.forget(); await press(m); m.run("routeSource('/Other.mkv')"); await m.settle(); asked[2](E3); await m.settle();
  assert.deepEqual(opened(m), ['/Other.mkv']);
});

// The folder answers when the test says so.
async function slowFolder(m) { const asked = []; m.answers.fsSiblings = () => new Promise((r) => asked.push(() => r({ next: E2 }))); m.forget(); return async () => { asked.forEach((f) => f()); await m.settle(); }; }
const cardUp = (m) => !m.el('upnext').classList.contains('hidden');

test('a press as the film ends still plays the next one; as the film goes to a TV, it is not played here', async () => {
  const m = await playing(); await at(m, LONG - 1); const answer = await slowFolder(m);
  await press(m); await m.emit('player.onEvent', { type: 'end-file', reason: 0 }); await answer(); await loaded(m);
  assert.deepEqual([opened(m), cardUp(m)], [[E2], false]);
  const c = await playing(); await at(c, CREDITS + 5); const late = await slowFolder(c);
  await press(c); await CASTS['Google Cast'].start(c); await late();
  assert.deepEqual(opened(c), []);
});

test('× puts it away for this film only', async () => {
  const m = await playing(); await at(m, CREDITS + 5);
  await m.click(m.el('nextep-no')); assert.equal(up(m), false);
  await at(m, CREDITS + 60); await m.emit('credits.onFound', {}); assert.equal(up(m), false);
  m.run('routeSource(' + JSON.stringify(E2) + ')'); await loaded(m); await at(m, CREDITS + 5);
  assert.equal(up(m), true);
});

test('Return plays it, unless something else has the keyboard; Esc keeps its own job', async () => {
  const m = await playing(); await at(m, CREDITS + 5); m.forget();
  m.el('settings-modal').classList.remove('hidden'); await m.key(13, 'Enter'); assert.deepEqual(opened(m), [], 'a dialog is open');
  m.el('settings-modal').classList.add('hidden');
  m.el('menu-subs').classList.remove('hidden'); await m.key(13, 'Enter'); assert.deepEqual(opened(m), [], 'a menu is open');
  m.el('menu-subs').classList.add('hidden');
  m.el('playpause').focus(); await m.key(13, 'Enter'); assert.deepEqual(opened(m), [], 'that is the focused button\'s Return'); m.el('playpause').blur();
  m.run('st.fs = true'); await m.key(27, 'Escape'); assert.deepEqual([up(m), m.calls('fullscreen.toggle').length], [true, 1]);
  await m.key(13, 'Enter'); assert.deepEqual(opened(m), [E2]);
});

test('Return does nothing when the button is not up', async () => {
  const m = await playing(); await at(m, 100); m.forget(); await m.key(13, 'Enter');
  assert.deepEqual(opened(m), []);
});

test('the end of the film is still the Up next card', async () => {
  const m = await playing(); await at(m, LONG - 1);
  await m.emit('player.onEvent', { type: 'end-file', reason: 0 });
  assert.deepEqual([up(m), m.el('upnext').classList.contains('hidden')], [false, false]);
  const q = await queue(['/a.mkv', '/b.mkv']); await at(q, LONG - 1); assert.equal(up(q), true);
  await q.emit('player.onEvent', { type: 'end-file', reason: 0 });
  assert.deepEqual([up(q), q.el('upnext').classList.contains('hidden')], [false, false], 'a queue');
});

test('once the film is over it is gone: while the folder is asked for the card, and after an error', async () => {
  for (const reason of [0, 4]) {
    const m = await playing(); await at(m, CREDITS + 5); m.answers.fsSiblings = () => new Promise(() => {});
    await m.emit('player.onEvent', { type: 'end-file', reason });
    assert.equal(up(m), false, 'reason ' + reason);
  }
});

test('two quick clicks on it are not a double click on the picture', async () => {
  const m = await playing(); await at(m, CREDITS + 5);
  m.el('nextep-no').dispatchEvent({ type: 'dblclick' }); assert.equal(m.calls('fullscreen.toggle').length, 0);
  m.el('player').dispatchEvent({ type: 'dblclick' }); assert.equal(m.calls('fullscreen.toggle').length, 1);
});

test('asking the folder for the button never cancels a Next that is asking too', async () => {
  const m = await playing(); m.forget();
  m.run('playNext(); refreshNext()'); await m.settle();
  assert.deepEqual(opened(m), [E2]);
});

test('Stop and home: it goes, and watching the same film again brings it back', async () => {
  const m = await playing(); await at(m, CREDITS + 5); await m.click(m.el('nextep-no'));
  m.run('stop()'); await m.settle(); assert.equal(up(m), false);
  m.run('routeSource(' + JSON.stringify(E1) + ')'); await loaded(m); await at(m, CREDITS + 5);
  assert.equal(up(m), true);
});

// On every other kind of TV it is beside Stop casting, by the TV's clock, and keeps going on that TV.
const CASTS = {
  'Google Cast': { start: (m) => m.emit('cast.onEvent', { type: 'started', host: '10.0.0.5' }), clock: (m, cur) => m.emit('cast.onEvent', { type: 'status', cur, dur: LONG }),
    left: (m) => m.emit('cast.onEvent', { type: 'stopped' }), again: (m) => m.calls('cast.load'), want: [['10.0.0.5']] },
  DLNA: { start: (m) => m.emit('dlna.onEvent', { type: 'started', location: 'http://tv/d.xml' }), clock: (m, cur) => m.emit('dlna.onEvent', { type: 'status', cur, dur: LONG }),
    left: (m) => m.emit('dlna.onEvent', { type: 'stopped' }), again: (m) => m.calls('dlna.load'), want: [['http://tv/d.xml']] },
  AirPlay: { start: (m) => m.emit('airplay.onEvent', { type: 'external', active: true }), clock: (m, cur) => m.emit('airplay.onEvent', { type: 'time', cur, dur: LONG }),
    left: (m) => m.emit('airplay.onEvent', { type: 'external', active: false }), again: (m) => m.calls('airplay.rejoin'), want: [[]] }
};
for (const [name, c] of Object.entries(CASTS)) {
  for (const [kind, open, next] of [['a folder', () => playing(), E2], ['a season pack', () => pack(), 9], ['a queue', () => queue(['/a.mkv', '/b.mkv']), '/b.mkv']]) {
    test(name + ', ' + kind + ': the press goes on to the next one on the same TV', async () => {
      const m = await open(); await at(m, 60); await c.start(m);
      const film = m.run('currentKey');
      await c.clock(m, CREDITS - 5); assert.equal(upCast(m), false);
      await c.clock(m, CREDITS + 5); assert.deepEqual([upCast(m), up(m)], [true, false], 'one button, beside Stop casting');
      assert.equal(m.el('cast-next-w').textContent, kind === 'a queue' ? 'Play next' : 'Next episode');
      m.forget(); await m.click(m.el('cast-next'));
      assert.deepEqual(kind === 'a season pack' ? m.calls('torrent.selectFile')[0][0] : opened(m)[0], next);
      const saved = m.calls('history.save').filter(([src]) => src === film).map(([, pos]) => pos);
      assert.deepEqual([...new Set(saved)], [CREDITS + 5], 'its place on the TV, not where the cast began');
      if (kind === 'a season pack') await m.emit('torrent.onReady', { url: 'http://127.0.0.1:1/9' });
      await c.left(m); // main ends the old cast as the next film opens
      await loaded(m); await m.emit('airplay.onEvent', { type: 'castable', castable: true });
      assert.deepEqual(c.again(m), c.want);
      assert.equal(m.el('handback').classList.contains('hidden'), true, 'the TV did not "stop"');
    });
  }
}

test('a cast begun in the credits: the player\'s button goes at once, the TV\'s waits for the TV', async () => {
  for (const c of Object.values(CASTS)) {
    const m = await playing(); await at(m, CREDITS + 5); assert.equal(up(m), true);
    await c.start(m); assert.deepEqual([up(m), upCast(m)], [false, false]);
    await c.clock(m, CREDITS + 6); assert.deepEqual([up(m), upCast(m)], [false, true]);
  }
});

test('a cast that has moved on starts the next film without the button', async () => {
  const m = await playing(); await CASTS.DLNA.start(m); await CASTS.DLNA.clock(m, CREDITS + 5); await m.click(m.el('cast-next'));
  await CASTS.DLNA.left(m); await loaded(m); await m.emit('airplay.onEvent', { type: 'castable', castable: true }); await CASTS.DLNA.start(m);
  assert.equal(upCast(m), false); await CASTS.DLNA.clock(m, 5); assert.equal(upCast(m), false);
});

// ---- The Spritz TV app shows its own button; the Mac tells it when.
const told = (m) => m.calls('receiver.command').filter(([, what]) => what === 'nextbutton').map(([id, , arg]) => ({ id, ...arg }));
const answered = (m) => m.calls('receiver.command').filter(([, what]) => what === 'answer').map(([, , a]) => a);
const remote = (m, more) => m.emit('receiver.onEvent', { type: 'upnext', receiverId: 'lg', choice: 'play', mediaId: 'm1', req: 7, ...more });
async function onTv(open = playing) { const m = await open(); await at(m, 60); m.run('playOnReceiver(receiverTargets[0])'); await m.settle(); return m; }
const reports = (m, currentTime) => m.emit('receiver.onEvent', { type: 'targets', targets: [{ ...TV, playback: { mediaId: 'm1', state: 'playing', paused: false, currentTime, durationSec: LONG } }] });

test('the TV is told the second and what follows, in time for it to come up by itself', async () => {
  const m = await onTv();
  assert.deepEqual(told(m), [{ id: 'lg', mediaId: 'm1', sec: CREDITS, title: 'Show.S01E02', queue: false }]);
  await reports(m, CREDITS + 5);
  assert.deepEqual([up(m), upCast(m)], [false, false], 'the TV has its own');
  const q = await onTv(() => queue(['/a.mkv', '/b.mkv'])); assert.equal(told(q)[0].queue, true);
});

test('with shuffle on, a name goes along only when what follows is certain', async () => {
  const folder = await onTv(async () => { const m = await playing(); m.run('settings.shuffle = true; refreshNext()'); await m.settle(); return m; });
  assert.equal(told(folder)[0].title, 'Show.S01E02', 'a folder is never shuffled');
  const list = await onTv(async () => { const m = await queue(['/a.mkv', '/b.mkv', '/c.mkv']); m.run('settings.shuffle = true; refreshNext()'); await m.settle(); return m; });
  assert.deepEqual([told(list)[0].title, told(list)[0].queue], ['', true], 'picked at the press');
});

test('the TV hears of a better time, and that nothing follows any more, once each', async () => {
  let found = null;
  const m = await onTv(() => queue(['/a.mkv', '/b.mkv'], { 'credits.at': () => found, 'fsSiblings': () => null }));
  assert.equal(told(m)[0].sec, LONG - 60); m.forget();
  found = CREDITS; await m.emit('credits.onFound', {}); await m.emit('credits.onFound', {}); await reports(m, 100);
  assert.deepEqual(told(m).map((x) => x.sec), [CREDITS]); m.forget();
  m.run('removeQueueItem(1); syncNavButtons()'); await m.settle();
  assert.deepEqual(told(m), [{ id: 'lg', mediaId: 'm1', none: true }]);
});

test('a TV playing something nothing follows is told nothing', async () => {
  const m = await onTv(() => playing(E3));
  assert.deepEqual(told(m), []);
});

test('after a change of audio the TV holds the film under a new name, and is told again', async () => {
  const m = await onTv(); m.forget();
  await m.emit('receiver.onEvent', { type: 'track-load', receiverId: 'lg', previousMediaId: 'm1', mediaId: 'm1b' });
  assert.deepEqual(told(m).map((x) => x.mediaId), ['m1b']);
});

test('pressed on the TV: the next episode opens here and goes to that TV', async () => {
  const m = await onTv(); await reports(m, CREDITS + 5); m.forget(); m.run('autoAdvances = 3');
  await remote(m);
  assert.deepEqual(opened(m), [E2]);
  assert.deepEqual(m.calls('receiver.command').filter(([, what]) => what === 'stop'), [], 'the TV keeps its picture');
  assert.deepEqual(answered(m)[0], { request: 'upnext', state: 'working', stage: 'opening', req: 7 });
  assert.deepEqual(m.calls('history.save').map(([src, pos]) => [src, pos]), [[E1, CREDITS + 5]]);
  assert.equal(m.run('autoAdvances'), 0, 'someone is there: no "Still watching?" for a while');
  await loaded(m); assert.equal(m.calls('receiver.play')[0][0], 'lg');
});

test('pressed on the TV, but the film left it before the folder answered: nothing more is opened', async () => {
  for (const [meanwhile, want] of [["routeSource('/Other.mkv')", ['/Other.mkv']], ['leaveReceiver(false)', []]]) {
    const m = await onTv(); await reports(m, CREDITS + 5); const answer = await slowFolder(m);
    await remote(m); m.run(meanwhile); await m.settle(); await answer();
    assert.deepEqual(opened(m), want, meanwhile);
  }
});

test('a press about another film, or from another TV, is not played', async () => {
  for (const more of [{ mediaId: 'm0' }, { receiverId: 'den' }, { mediaId: undefined }]) {
    const m = await onTv(); await reports(m, CREDITS + 5); m.forget(); await remote(m, more);
    assert.deepEqual(opened(m), [], JSON.stringify(more));
  }
});

test('nothing follows any more when the press arrives: the TV is told so, and the film plays on', async () => {
  let there = true;
  const m = await onTv(() => playing(E1, { 'fsSiblings': () => there ? { dir: '/Show', files: [], index: 0, next: E2 } : null }));
  await reports(m, CREDITS + 5); there = false; m.forget(); await remote(m);
  assert.deepEqual(answered(m), [{ request: 'upnext', state: 'refused', reason: 'changed', req: 7 }]);
  assert.deepEqual([opened(m), m.run('engine')], [[], 'receiver']);
});

test('a press that crosses the end of the film is the Up next card\'s Play now', async () => {
  const m = await onTv(); await reports(m, LONG - 1);
  await m.emit('receiver.onEvent', { type: 'targets', targets: [{ ...TV, playback: { mediaId: 'm1', state: 'ended', currentTime: LONG, durationSec: LONG } }] });
  assert.equal(m.el('upnext').classList.contains('hidden'), false); m.forget(); await remote(m);
  assert.deepEqual(opened(m), [E2]);
});
