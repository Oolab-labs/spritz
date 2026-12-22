'use strict';
// The connection drops for a moment around the end of a film. The TV came back saying it had finished that film, and the
// Mac sent it the film again, over the Up next card. Now it is taken at its word: the card carries on, a film that ended
// meanwhile is treated as any film that ends, and nobody is left sitting on a finished one.
// The whole Mac window, main.js's own command handler, the real service and a real socket; the test is the TV and mpv.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { withMac, until, FILM } = require('./helpers/receiver-mac');
const { macWindow } = require('./helpers/mac-window');
const { tv: tvPage, film } = require('./helpers/tv-page');

const LONG = 3000, E1 = '/Show/Show.S01E01.mkv', E2 = '/Show/Show.S01E02.mkv', FOLDER = [E1, E2];
const ENDED = { ...FILM, currentTime: LONG, state: 'ended' };
const got = (c, type) => c.msgs.filter((m) => m.type === type);
const settle = () => new Promise((r) => setTimeout(r, 120));
const shown = (m) => !m.el('upnext').classList.contains('hidden');
const opened = (m) => m.calls('player.load').map(([src]) => src);

// What the window asks of a TV, through main.js as it is written.
function commands(svc) {
  const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  const a = main.indexOf("ipcMain.handle('receiver:command'"), b = main.indexOf('\n  });', a);
  assert.ok(a > 0 && b > a);
  let handler = null;
  vm.runInNewContext(main.slice(a, b + 6), { ipcMain: { handle: (_, f) => { handler = f; } }, startReceivers: () => svc, outgoing: { keptFor: () => false },
    retireReceiverRequest() {}, applyStreamCache() {}, mpvLastUrl: null, pendingReceiverOperation: null, receiverPlan: null });
  return (receiverId, command, arg) => handler(null, { receiverId, command, arg });
}
async function loaded(m) {
  await m.settle(); await m.emit('player.onEvent', { type: 'file-loaded' });
  for (const [name, value] of [['duration', LONG], ['time-pos', 0], ['pause', false]]) await m.emit('player.onEvent', { type: 'property-change', name, value });
}
// The window has sent `src` to the TV, which plays it.
async function onTv({ svc, connect }, src = E1, over) {
  const c = await connect(null);
  let films = 0;
  const m = macWindow({
    'history.recents': () => [], 'receiver.pending': () => [], 'receiver.list': () => svc.targets(), 'receiver.command': commands(svc),
    'receiver.play': (id) => { const film = { ...FILM, mediaId: 'm' + (++films) }; return { ...svc.play(id, { ...film, url: 'http://mac/' + films + '.m3u8' }), mediaId: film.mediaId }; },
    'fsSiblings': (p) => ({ dir: '/Show', files: FOLDER.map((f) => f.slice(6)), index: FOLDER.indexOf(p), next: FOLDER[FOLDER.indexOf(p) + 1] || null }),
    ...over
  });
  svc.on('targets', (targets) => m.emit('receiver.onEvent', { type: 'targets', targets: JSON.parse(JSON.stringify(targets)) }));
  svc.on('playback-stopped', (e) => m.emit('receiver.onEvent', { type: e.closed ? 'closed' : 'stopped', ...e }));
  await m.settle();
  m.run('routeSource(' + JSON.stringify(src) + ')'); await loaded(m);
  m.run('playOnReceiver(receiverTargets[0])');
  await until('the film on the TV', () => got(c, 'load').length === 1);
  c.report('loaded', { ...FILM, durationSec: LONG }); c.report('state', { ...FILM, state: 'playing' });
  await until('the Mac following it', () => m.run('!!(activeReceiver && activeReceiver.confirmed)'));
  return { m, c };
}
// The same, and the film has ended: Up next is counting down on the Mac and on the TV.
async function counting(mac) {
  const { m, c } = await onTv(mac);
  c.report('state', { ...FILM, state: 'ended' });
  await until('the card', () => got(c, 'upnext').length === 1);
  assert.equal(shown(m), true);
  return { m, c };
}
async function drop({ svc }, c) { c.drop(); await until('the drop', () => svc.targets()[0].status === 'offline'); }
// Back on the finished film. After its greeting the TV app reports the film as if it had not ended (announce()).
async function back({ connect }) {
  const c = await connect(ENDED);
  c.report('loaded', { ...FILM, durationSec: LONG }); c.report('state', { ...FILM, state: 'playing' });
  await settle();
  return c;
}

test('Up next carries on through a dropped connection: the finished film is not sent again, and the card comes back', () => withMac(async (mac) => {
  const { m, c } = await counting(mac);
  await drop(mac, c); await m.tick(2000);
  const tv = await back(mac);
  assert.equal(got(tv, 'load').length, 0, 'the film that had finished was sent to the TV again');
  assert.deepEqual(got(tv, 'upnext').map((x) => [x.title, x.left]), [['Show.S01E02', 6]], 'the card, at once');
  await m.tick(1000); await settle();
  assert.equal(got(tv, 'upnext').at(-1).left, 5, 'and it goes on counting');
  assert.deepEqual(opened(m), [E1]);
  await m.tick(5000); assert.deepEqual(opened(m), [E1, E2]);
  await loaded(m); await until('the next film', () => got(tv, 'load').length === 1);
  assert.equal(got(tv, 'load')[0].mediaId, 'm2'); assert.equal(got(tv, 'stop').length, 0);
}));

test('the film ended during the drop: the Mac hears it when the TV is back, and offers the next one there', () => withMac(async (mac) => {
  const { m, c } = await onTv(mac);
  await drop(mac, c); assert.equal(shown(m), false);
  assert.equal(mac.svc.command('lg-1', 'pause').ok, false, 'pressed meanwhile: it does not reach the TV, nor let it go');
  const tv = await back(mac);
  assert.equal(got(tv, 'load').length, 0, 'the film that had finished was sent to the TV again');
  assert.equal(shown(m), true); assert.deepEqual(got(tv, 'upnext').map((x) => x.left), [8]); assert.equal(got(tv, 'stop').length, 0);
}));

test('the film ended during the drop and nothing follows: the TV is sent home', () => withMac(async (mac) => {
  const { m, c } = await onTv(mac, E2);
  await drop(mac, c);
  const tv = await back(mac);
  assert.equal(got(tv, 'load').length, 0); assert.equal(got(tv, 'stop').length, 1, 'the TV was left on the finished film');
  assert.deepEqual([shown(m), m.run('st.ended'), m.run('engine')], [false, true, 'mpv'], 'the Mac offers Replay');
}));

// A lookup of what follows that takes its time: `answer` gives the last one asked for.
function slowFolder() { const f = { over: { 'fsSiblings': () => new Promise((r) => { f.answer = r; }) } }; return f; }
async function endedBeforeTheAnswer(mac, folder) {
  const { m, c } = await onTv(mac, E1, folder.over);
  c.report('state', { ...FILM, state: 'ended' }); await until('the Mac hearing it', () => m.run('tvUpNext') === 'lg-1'); await m.settle();
  await drop(mac, c);
  return m;
}

test('"Still watching?", asked while the TV was away, is there when it is back, and is answered from it', () => withMac(async (mac) => {
  const folder = slowFolder(), m = await endedBeforeTheAnswer(mac, folder);
  m.run('autoAdvances = 3; lastInputAt = Date.now() - 2 * 60 * 60 * 1000');
  folder.answer({ dir: '/Show', files: [], index: 0, next: E2 }); await m.settle(); assert.equal(shown(m), true);
  const tv = await back(mac);
  assert.deepEqual(got(tv, 'upnext').map((x) => x.still), [true]); assert.equal(got(tv, 'load').length, 0);
  mac.svc.on('upnext-choice', (e) => m.emit('receiver.onEvent', { type: 'upnext', ...e }));
  tv.report('upnextChoice', { choice: 'play' });
  await until('the next film opening', () => opened(m).length === 2); assert.deepEqual(opened(m), [E1, E2]);
}));

test('the countdown ran out while the TV was away: it waits, without the card, for the next film', () => withMac(async (mac) => {
  const { m, c } = await counting(mac);
  await drop(mac, c); await m.tick(8000); assert.deepEqual(opened(m), [E1, E2]);
  const tv = await back(mac);
  assert.deepEqual([got(tv, 'load').length, got(tv, 'stop').length, got(tv, 'upnext').length], [0, 0, 0]);
  await loaded(m); await until('the next film', () => got(tv, 'load').length === 1);
  assert.equal(got(tv, 'load')[0].mediaId, 'm2');
}));

// What the TV could not hear while it was away.
const meanwhile = {
  'Cancel on the Mac': async (mac) => { const { m, c } = await counting(mac); await drop(mac, c); await m.click(m.el('upnext-cancel')); },
  'Cancel just before the Mac noticed the drop': async (mac) => { const { m, c } = await counting(mac); await m.click(m.el('upnext-cancel')); await until('the Stop it never heard', () => got(c, 'stop').length); await drop(mac, c); },
  'nothing found to follow it': async (mac) => { const folder = slowFolder(), m = await endedBeforeTheAnswer(mac, folder); folder.answer(null); await m.settle(); assert.equal(m.run('st.ended && !advancing'), true); },
  'the next film staying on the Mac': async (mac) => {
    const { m, c } = await counting(mac); await drop(mac, c); await m.tick(8000); await loaded(m);
    assert.deepEqual(opened(m), [E1, E2]); assert.equal(m.calls('receiver.play').length, 1, 'only the first film went to the TV');
  }
};
for (const [what, happens] of Object.entries(meanwhile)) {
  test(what + ', while the TV was away: it is sent home when it is back', () => withMac(async (mac) => {
    await happens(mac);
    const tv = await back(mac);
    assert.deepEqual([got(tv, 'load').length, got(tv, 'stop').length, got(tv, 'upnext').length], [0, 1, 0]);
  }));
}

test('a TV that was let go is left alone on anything but that film, finished', () => withMac(async (mac) => {
  await meanwhile['Cancel on the Mac'](mac);
  for (const playing of [{ ...ENDED, mediaId: 'other' }, { ...ENDED, state: 'playing' }]) {
    const tv = await mac.connect(playing); await settle();
    assert.deepEqual([got(tv, 'load').length, got(tv, 'stop').length], [0, 0], JSON.stringify(playing));
    await drop(mac, tv);
  }
}));

test('a TV that finished another film, or an older transport of this one, is sent the film, as before', () => withMac(async ({ connect, casting }) => {
  await casting();
  for (const playing of [{ ...ENDED, mediaId: 'other' }, { ...ENDED, epoch: 'e0' }]) {
    const tv = await connect(playing); await until('the film', () => got(tv, 'load').length === 1);
    assert.equal(got(tv, 'load')[0].epoch, 'e1'); assert.equal(got(tv, 'stop').length, 0);
  }
}));

test('choosing a film the TV has finished plays it again', () => withMac(async ({ svc, connect, casting }) => {
  await casting();
  const tv = await connect(ENDED); await settle(); assert.equal(got(tv, 'load').length, 0);
  assert.equal(svc.play('lg-1', { ...FILM, url: 'http://mac/a.m3u8' }).loaded, true);
  await until('the film', () => got(tv, 'load').length === 1);
}));

// The TV's own page, for both ways a film ends on the LG.
const ends = { 'the player says it ended': (v) => { v.ended = true; v.L.ended.forEach((f) => f({})); }, 'its clock runs out (HLS)': (v) => { v.currentTime = Infinity; } };
for (const [how, end] of Object.entries(ends)) {
  test('on the TV, where ' + how + ': the card goes with the connection, and is back with it', () => withMac(async (mac) => {
    const page = tvPage(), card = () => !page.el('upnext').hidden; film(page);
    end(page.v); page.tick(1000);
    assert.equal(page.sent.filter(([type]) => type === 'state').at(-1)[1].state, 'ended');
    const { c } = await counting(mac);
    page.msg(got(c, 'upnext')[0]); assert.equal(card(), true);
    await drop(mac, c); page.tick(4000); assert.equal(card(), false);
    page.sent.length = 0; page.msg({ type: 'hello', sid: 's', nonce: 'n' }); page.run('authed = true');
    const tv = await mac.connect(JSON.parse(JSON.stringify(page.sent.find(([type]) => type === 'hello')[1].playing))); await settle();
    for (const x of tv.msgs) if (!/^(hello|auth)/.test(x.type)) page.msg(x);
    assert.equal(card(), true); assert.equal(page.run('filmEnded()'), true, 'and the film behind it is still the finished one');
  }));
}
