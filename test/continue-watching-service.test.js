'use strict';
// "Continue watching" on its way between the Mac and a TV: the real service on a real socket with a scripted TV, and the
// switch in Settings from the window through the bridge to main.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { withMac, until, FILM } = require('./helpers/receiver-mac');
const { macWindow } = require('./helpers/mac-window');
const { mac, names } = require('./helpers/tv-offers');

const ID = (c) => c.repeat(16), JPEG = 'data:image/jpeg;base64,/9j/', one = (id, title) => ({ id, title, positionSec: 60, durationSec: 600, at: 1 });
const LIST = { ...one(ID('a'), 'A'), more: [one(ID('b'), 'B'), one(ID('c'), 'C')] };
const of = (c, type) => c.msgs.filter((m) => m.type === type);
const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));

test('a TV that proves itself gets the list, then the other titles\' pictures', async () => {
  const lastPictures = async (id, send) => { for (const x of ['b', 'c']) assert.equal(send(ID(x), JPEG), true); };
  await withMac(async ({ connect }) => {
    const c = await connect(null); await until('the pictures', () => of(c, 'lastframe').length === 2);
    const [m] = of(c, 'lastwatched'); assert.deepEqual([m.id, m.title, m.more.map((x) => [x.id, x.title])], [ID('a'), 'A', [[ID('b'), 'B'], [ID('c'), 'C']]]);
    assert.deepEqual(of(c, 'lastframe').map((x) => [x.id, x.frame]), [[ID('b'), JPEG], [ID('c'), JPEG]]);
    assert.ok(c.msgs.indexOf(m) < c.msgs.indexOf(of(c, 'lastframe')[0]));
  }, { lastWatched: async () => LIST, lastPictures });
});

test('no pictures while the TV has a film; its end brings them', async () => {
  let asked = 0;
  await withMac(async ({ svc, connect }) => {
    const c = await connect(null); await until('the first', () => asked === 1);
    svc.play('lg-1', { ...FILM, url: 'http://mac/a.m3u8' }); await until('the load', () => of(c, 'load').length);
    await svc.announceLast('lg-1'); await settle(); assert.deepEqual([of(c, 'lastwatched').length, asked], [2, 1], 'on its way there');
    c.report('loaded', { ...FILM, durationSec: 5000 }); c.report('state', { ...FILM, state: 'playing' }); await until('playing', () => svc.targets()[0].playback);
    await svc.announceLast('lg-1'); await settle(); assert.equal(asked, 1, 'and while it plays');
    svc.command('lg-1', 'stop'); c.report('state', { mediaId: null, state: 'idle' }); await settle();
    await svc.announceLast('lg-1'); await settle(); assert.equal(asked, 2);
  }, { lastWatched: async () => LIST, lastPictures: async () => { asked++; } });
});

test('pictures stop when a film begins, and nothing is looked up for a TV that is not there', async () => {
  let send = null, offers = 0;
  await withMac(async ({ svc, connect }) => {
    await svc.announceLast('lg-1'); assert.equal(offers, 0, 'the TV is off');
    const c = await connect(null); await until('the first', () => send); assert.equal(send(ID('b'), JPEG), true);
    svc.play('lg-1', { ...FILM, url: 'http://mac/a.m3u8' }); await until('the load', () => of(c, 'load').length); assert.equal(send(ID('c'), JPEG), false);
    await settle(); assert.equal(of(c, 'lastframe').length, 1);
  }, { lastWatched: async () => { offers++; return LIST; }, lastPictures: async (id, f) => { send = f; } });
});

test('an older TV app is told that its film is gone before it is offered another one', async (t) => {
  let offers = 0; const later = [], real = setTimeout; t.after(() => { global.setTimeout = real; });
  await withMac(async ({ svc, connect }) => {
    const c = await connect(null); await until('the list', () => of(c, 'lastwatched').length === 1); offers = 0;
    global.setTimeout = (f, ms, ...a) => (ms > 5000 && ms < 8000 ? (later.push(f), { unref() {} }) : real(f, ms, ...a));
    await svc.announceLast('lg-1', { gone: 'Film' }); await settle(); global.setTimeout = real;
    const [, m] = of(c, 'lastwatched'); assert.deepEqual([m.gone, m.title, offers, later.length], ['Film', undefined, 0, 1], 'alone, so the TV shows it for its 6 s');
    later[0](); await until('the list again', () => of(c, 'lastwatched').length === 3); assert.equal(of(c, 'lastwatched')[2].title, 'A');
  }, { lastWatched: async () => { offers++; return LIST; } });
});

// The list no longer waits for the first film's picture (test/tv-list-does-not-wait-for-picture.test.js), so that picture
// can follow the list too, and a TV with one film must be asked about as well. It used to be asked only when there
// were other titles.
test('one title whose picture was not ready gets it after the list', async () => {
  await withMac(async ({ connect }) => {
    const c = await connect(null); await until('the picture', () => of(c, 'lastframe').length === 1);
    const [m] = of(c, 'lastwatched'); assert.deepEqual([m.id, 'frame' in m, 'more' in m], [ID('a'), false, false]);
    assert.deepEqual(of(c, 'lastframe').map((x) => [x.id, x.frame]), [[ID('a'), JPEG]]);
  }, { lastWatched: async () => one(ID('a'), 'A'), lastPictures: async (id, send) => { assert.equal(send(ID('a'), JPEG), true); } });
});

test('an offer that a newer one replaces is not sent, and "nothing to offer" asks for no pictures', async () => {
  let offer = one(ID('a'), 'A'), asked = 0;
  await withMac(async ({ svc, connect }) => {
    const c = await connect(null); await until('the offer', () => of(c, 'lastwatched').length === 1);
    await until('asked once, for the one title', () => asked === 1);
    offer = undefined; assert.equal(await svc.announceLast('lg-1'), false); await settle();
    assert.deepEqual([of(c, 'lastwatched').length, asked], [1, 1], 'silence, not "nothing to offer"');
    offer = null; await svc.announceLast('lg-1'); await until('none', () => of(c, 'lastwatched').length === 2); assert.equal('title' in of(c, 'lastwatched')[1], false);
    await settle(); assert.equal(asked, 1, 'no film, no pictures');
  }, { lastWatched: async () => offer, lastPictures: async () => { asked++; } });
});

test('what the TV asks reaches the Mac with the id it was given; a refusal goes back', async () => {
  await withMac(async ({ svc, connect }) => {
    const got = []; svc.on('carryon', (e) => got.push(e)); const c = await connect(null);
    c.report('carryon', { from: 'resume', id: ID('b') }); c.report('carryon', { from: 'episode', play: 3, id: ID('b') }); c.report('carryon', { from: 'remove', id: ID('c') }); c.report('carryon', { from: 'start' });
    await until('all four', () => got.length === 4);
    assert.deepEqual(got.map(({ from, id, play }) => [from, id, play]), [['resume', ID('b'), undefined], ['episode', ID('b'), 3], ['remove', ID('c'), undefined], ['start', undefined, undefined]]);
    svc.command('lg-1', 'answer', { request: 'carryon', state: 'refused', reason: 'gone', req: 4 }); await until('the refusal', () => of(c, 'answer').length);
    assert.deepEqual([of(c, 'answer')[0].reason, of(c, 'answer')[0].req], ['gone', 4]);
  }, { lastWatched: async () => LIST });
});

// ---- Settings ----------------------------------------------------------------------------------------------------

const read = (f) => fs.readFileSync(path.join(__dirname, '../src', f), 'utf8');
function bridge() {
  const sent = []; let api;
  vm.runInNewContext(read('preload/preload.js'), { console, process: { platform: 'darwin', argv: [], env: {} }, window: { addEventListener() {} }, require: () => ({ webUtils: {}, webFrame: {},
    contextBridge: { exposeInMainWorld: (_n, a) => { if (a && a.receiver) api = a; } }, ipcRenderer: { send: (...a) => sent.push(JSON.parse(JSON.stringify(a))), invoke() {}, on() {}, removeListener() {} } }) });
  return { api, sent };
}

test('the switch in Settings is on at first; turned off, it is kept, and each TV is offered only the last film', async (t) => {
  const w = macWindow({ 'history.recents': () => [], 'receiver.list': () => [], 'receiver.pending': () => [], 'vpnStatus': () => ({ active: false }) }); await w.settle();
  const told = () => w.calls('receiver.continueSetting').pop(), box = w.el('set-continuetv');
  assert.deepEqual(told(), [true], 'main is told as the window opens');
  w.run('openSettings()'); assert.equal(box.checked, true);
  box.checked = false; box.dispatchEvent({ type: 'change' }); await w.settle();
  assert.deepEqual(told(), [false]); assert.equal(JSON.parse(w.w.localStorage.getItem('spritz-settings')).continueOnTv, false);
  box.checked = true; w.run('openSettings()'); assert.equal(box.checked, false, 'Settings shows it off the next time');
  const b = bridge(), m = mac(t); m.played(m.file('Older.mkv')); m.played(m.file('Newer.mkv')); assert.equal(names(await m.offer()).length, 2);
  b.api.receiver.continueSetting(...told()); const [channel, payload] = b.sent.pop();
  assert.equal(channel, 'receiver:continue-setting'); m.setting(payload.on); assert.deepEqual(names(await m.offer()), ['Newer']);
});
