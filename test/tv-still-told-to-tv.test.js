'use strict';

// The Mac tells a TV that the big picture of a film is ready (step 3 of the TV app plan, part 3). The picture itself is
// in the table the LAN server answers from (tv-stills.js, test/tv-still-made-kept-served.test.js); what goes to the TV
// is a new message, `laststill`: the film's id on that TV and a token. Never an address: the TV builds that itself.
//
//   after the list and the small pictures, one `laststill` per film that has a big picture, the first film first;
//   none for a torrent or a link (they have no picture), none for an episode not yet begun ("Up next" keeps a plain home);
//   none while the TV holds a film, and they stop when one begins;
//   none to a TV app from before this message, so no picture is made for a TV that cannot show it;
//   a film that has left the list loses its picture, and a TV that is forgotten loses all of them.
//
// Nothing in the app asks for this yet (main.js gives the service no `lastStills`), and no TV app reads the message.
//
// The real protocol, the real list maker (receiver-continue.js) and the real service on a real socket with a scripted TV.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const proto = require('../src/main/receiver-protocol');
const { create } = require('../src/main/receiver-continue');
const { createStills } = require('../src/main/tv-stills');
const { withMac, until, FILM } = require('./helpers/receiver-mac');
const { tv } = require('./helpers/tv-page');

const ID = (c) => c.repeat(16), TOKEN = 'ab'.repeat(16), SMALL = 'data:image/jpeg;base64,/9j/';
const big = (fill, n = 2000) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, fill)]);
const one = (id, title) => ({ id, title, positionSec: 60, durationSec: 600, at: 1 });
const LIST = { ...one(ID('a'), 'A'), more: [one(ID('b'), 'B'), one(ID('c'), 'C')] };
const of = (c, type) => c.msgs.filter((m) => m.type === type);
const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const NEW_TV = { version: '0.9.0' }; // a TV app that knows the message

// ---- the message ----

test('the message carries a film\'s id and a token, and only a signed-in TV may be sent it', () => {
  const m = proto.laststill('s1', { id: ID('a'), still: TOKEN, now: 5 });
  assert.equal(m.type, 'laststill'); assert.equal(m.id, ID('a')); assert.equal(m.still, TOKEN);
  assert.ok(proto.parse(proto.serialize(m)).ok);
  assert.ok(proto.POST_AUTH_ONLY.includes('laststill'), 'never to a TV that has not proved itself');
  assert.ok(proto.serialize(m).length < 300, 'small: nothing of the picture is in it');
  for (const still of [TOKEN.toUpperCase(), TOKEN.slice(1), TOKEN + 'a', 'http://192.168.1.2:5000/still/' + TOKEN + '.jpg', '../' + TOKEN.slice(3), '', null, 7]) {
    const r = proto.parse(proto.serialize({ ...m, still }));
    assert.equal(r.ok, false, 'a token is 32 hex characters, not ' + JSON.stringify(still));
  }
  assert.equal(proto.parse(proto.serialize({ ...m, id: 'not an id' })).ok, false);
});

// ---- which films, in which order (receiver-continue.js) ----

// Four titles played on one TV: a file, a torrent, an episode not begun ("Up next"), another file.
function listMaker({ still } = {}) {
  const played = [
    { key: '/films/One.mkv', title: 'One', choice: { still: { file: '/films/One.mkv', sec: 10 } } },
    { key: 'magnet:?xt=urn:btih:' + '1'.repeat(40) + '|0', title: 'Torrent', choice: {} },
    { key: '/films/Show.S01E02.mkv', title: 'Next', choice: { next: true, still: { file: '/films/Show.S01E02.mkv', sec: 90 } } },
    { key: '/films/Two.mkv', title: 'Two', choice: { still: { file: '/films/Two.mkv', sec: 20 } } }
  ];
  const asked = [];
  const maker = create({
    store: { list: () => played, get: () => played[0], remove() {} },
    choose: async (e) => ({ key: e.key, offer: { title: e.title }, ...e.choice }),
    episodes: async () => null, picture: async () => null, over: () => false, gone: async () => null,
    still: still || (async ({ file, sec }) => { asked.push(file + '@' + sec); return big(file.length); })
  });
  return { maker, asked, played };
}

test('big pictures: the first film first, then the others in row order; not a torrent, not an episode not yet begun', async () => {
  const { maker, asked } = listMaker(), sent = [];
  const offer = await maker.offer('tv', true);
  assert.deepEqual([offer.title, ...offer.more.map((t) => t.title)], ['One', 'Torrent', 'Next', 'Two']);
  await maker.stills('tv', (id, bytes) => { sent.push([id, bytes.length]); return true; });
  assert.deepEqual(asked, ['/films/One.mkv@10', '/films/Two.mkv@20']);
  assert.deepEqual(sent.map((s) => s[0]), [offer.id, offer.more[2].id]);
  assert.ok(sent.every((s) => s[1] > 4));
});

test('they stop when the TV cannot take one, and when a newer list has been made', async () => {
  const { maker } = listMaker(), sent = [];
  await maker.offer('tv', true);
  await maker.stills('tv', (id) => { sent.push(id); return false; });
  assert.equal(sent.length, 1, 'the TV could not take the first: the second is not made');

  let release; const held = new Promise((r) => { release = r; });
  const slow = listMaker({ still: async () => { await held; return big(1); } }), got = [];
  await slow.maker.offer('tv', true);
  const round = slow.maker.stills('tv', (id) => { got.push(id); return true; });
  await slow.maker.offer('tv', true);   // a film stopped, say: a new list
  release(); await round;
  assert.deepEqual(got, [], 'the picture belongs to the list before: it is not sent');
});

test('a picture that cannot be made is passed over, and the next film still gets its own', async () => {
  let n = 0;
  const { maker } = listMaker({ still: async () => { if (n++ === 0) throw new Error('no ffmpeg'); return big(2); } }), sent = [];
  const offer = await maker.offer('tv', true);
  await maker.stills('tv', (id) => { sent.push(id); return true; });
  assert.deepEqual(sent, [offer.more[2].id]);
  const none = listMaker({ still: async () => null }), s2 = [];
  await none.maker.offer('tv', true); await none.maker.stills('tv', (id) => { s2.push(id); return true; });
  assert.deepEqual(s2, []);
});

test('a list maker that was given no big-picture maker sends none', async () => {
  const played = [{ key: '/films/One.mkv', title: 'One' }];
  const maker = create({ store: { list: () => played, get: () => played[0], remove() {} }, choose: async (e) => ({ key: e.key, offer: { title: e.title }, still: { file: e.key, sec: 1 } }),
    episodes: async () => null, picture: async () => null, over: () => false, gone: async () => null });
  await maker.offer('tv', true);
  let called = 0; await maker.stills('tv', () => { called++; return true; });
  assert.equal(called, 0);
});

// ---- on its way to the TV (receiver-service.js) ----

test('a TV app that knows the message gets it after the list and the small pictures, and each token gives that picture', async () => {
  const stills = createStills();
  const lastPictures = async (id, send) => { for (const x of ['b', 'c']) assert.equal(send(ID(x), SMALL), true); };
  const lastStills = async (id, send) => { for (const x of ['a', 'b']) assert.equal(send(ID(x), big(x.charCodeAt(0))), true); };
  await withMac(async ({ connect }) => {
    const c = await connect(null, NEW_TV); await until('the big pictures', () => of(c, 'laststill').length === 2);
    const told = of(c, 'laststill');
    assert.deepEqual(told.map((m) => m.id), [ID('a'), ID('b')]);
    for (const m of told) assert.match(m.still, /^[0-9a-f]{32}$/);
    assert.equal(stills.get(told[0].still)[4], 'a'.charCodeAt(0), 'the first film\'s picture');
    assert.equal(stills.get(told[1].still)[4], 'b'.charCodeAt(0));
    const order = (m) => c.msgs.indexOf(m);
    assert.ok(order(of(c, 'lastwatched')[0]) < order(of(c, 'lastframe')[0]), 'the list first');
    assert.ok(order(of(c, 'lastframe')[1]) < order(told[0]), 'then the small pictures, then the big ones');
    assert.ok(told.every((m) => JSON.stringify(m).length < 300), 'the messages stay small');
  }, { lastWatched: async () => LIST, lastPictures, lastStills, stills });
});

test('a TV app from before the message is not sent it, and no picture is made for it', async () => {
  let asked = 0; const stills = createStills();
  for (const version of ['0.8.0', '0.6.2', undefined, 'nonsense']) {
    await withMac(async ({ connect }) => {
      const c = await connect(null, version === undefined ? {} : { version }); await until('the list', () => of(c, 'lastwatched').length === 1); await settle();
      assert.equal(of(c, 'laststill').length, 0, String(version));
    }, { lastWatched: async () => LIST, lastStills: async () => { asked++; }, stills });
  }
  assert.equal(asked, 0);
  assert.equal(stills.size(), 0);
  // And the ones that are new enough.
  for (const version of ['0.9.0', '0.9.1', '0.10.0', '1.0.0']) {
    let n = 0;
    await withMac(async ({ connect }) => { await connect(null, { version }); await until('asked, for ' + version, () => n === 1); }, { lastWatched: async () => LIST, lastStills: async () => { n++; }, stills });
  }
});

test('no big pictures while the TV has a film, and they stop when one begins', async () => {
  let send = null, rounds = 0; const stills = createStills();
  await withMac(async ({ svc, connect }) => {
    const c = await connect(null, NEW_TV); await until('the first round', () => send);
    assert.equal(send(ID('a'), big(1)), true);
    svc.play('lg-1', { ...FILM, url: 'http://mac/a.m3u8' }); await until('the load', () => of(c, 'load').length);
    assert.equal(send(ID('b'), big(2)), false, 'a film is on its way: the picture is not told');
    await settle(); assert.equal(of(c, 'laststill').length, 1);
    assert.equal(stills.size(), 1, 'and not kept for a TV that was not told of it');
    await svc.announceLast('lg-1'); await settle();
    assert.equal(rounds, 1, 'no new round while it has the film');
  }, { lastWatched: async () => LIST, lastStills: async (id, f) => { rounds++; send = f; }, stills });
});

test('a film that has left the list loses its picture; a TV that is forgotten loses all of them', async () => {
  const stills = createStills(); let list = LIST;
  const lastStills = async (id, send) => { for (const t of [list, ...(list.more || [])]) send(t.id, big(t.id.charCodeAt(0))); };
  await withMac(async ({ svc, connect }) => {
    const c = await connect(null, NEW_TV); await until('three pictures', () => of(c, 'laststill').length === 3);
    const [a, b, cc] = of(c, 'laststill').map((m) => m.still);
    assert.equal(stills.size(), 3);
    list = one(ID('a'), 'A');                                  // B and C were removed
    await svc.announceLast('lg-1'); await until('the new round', () => of(c, 'laststill').length === 4);
    assert.equal(stills.get(b), null); assert.equal(stills.get(cc), null);
    assert.equal(of(c, 'laststill')[3].still, a, 'A is named again under the token it had: it is the same picture (tv-still-same-picture-same-token.test.js)');
    assert.ok(stills.get(a), 'and its address still works');
    assert.equal(stills.size(), 1);
    stills.put('other-tv|' + ID('z'), big(9));                 // another TV's picture is not this one's to drop
    svc.revoke('lg-1');
    assert.equal(stills.size(), 1);
    assert.ok(stills.tokenOf('other-tv|' + ID('z')));
  }, { lastWatched: async () => list, lastStills, stills });
});

test('what is not a picture is not announced, and does not stop the ones after it', async () => {
  const stills = createStills();
  const lastStills = async (id, send) => {
    assert.equal(send(ID('a'), Buffer.from('not a picture')), true, 'passed over');
    assert.equal(send(ID('b'), big(3)), true);
  };
  await withMac(async ({ connect }) => {
    const c = await connect(null, NEW_TV); await until('one picture', () => of(c, 'laststill').length === 1); await settle();
    assert.deepEqual(of(c, 'laststill').map((m) => m.id), [ID('b')]);
  }, { lastWatched: async () => LIST, lastStills, stills });
});

test('a service that was given no table tells no TV anything', async () => {
  let asked = 0;
  await withMac(async ({ connect }) => {
    const c = await connect(null, NEW_TV); await until('the list', () => of(c, 'lastwatched').length === 1); await settle();
    assert.equal(of(c, 'laststill').length, 0); assert.equal(asked, 0);
  }, { lastWatched: async () => LIST, lastStills: async () => { asked++; } });
});

// ---- in the app (main.js, the window, the bridge) ----

const fs = require('fs'), path = require('path'), vm = require('vm');
const { mac } = require('./helpers/tv-offers');
const { macWindow } = require('./helpers/mac-window');
const F = require('../src/main/carry-frame');
const read = (f) => fs.readFileSync(path.join(__dirname, '../src', f), 'utf8');

test('the app makes the big picture of each film on this Mac, the last one first', async (t) => {
  const m = mac(t); m.played(m.file('Older.mkv')); m.played(m.file('Newer.mkv'));
  m.stillsSetting(true); await m.offer();
  const out = await m.stills();
  assert.equal(out.length, 2);
  assert.deepEqual(m.did.big.map((b) => b.film), ['Newer.mkv', 'Older.mkv']);
  assert.ok(out[0][1].startsWith('Newer.mkv@'), 'the picture of that film, at its place');
  assert.ok(m.did.big.every((b) => !b.turned), 'an ordinary film\'s colours are left alone');
});

test('none until the window has said the switch is on, and none while this Mac sends a film to a screen', async (t) => {
  const m = mac(t); m.played(m.file('A.mkv')); await m.offer();
  assert.deepEqual(await m.stills(), [], 'the window has not spoken yet');
  m.stillsSetting(true); m.did.casting = true;
  assert.deepEqual(await m.stills(), [], 'a film is on its way to a screen: the picture can wait');
  assert.equal(m.did.big.length, 0, 'and none was made');
  m.did.casting = false;
  assert.equal((await m.stills()).length, 1);
});

test('an HDR film has its colours turned where this ffmpeg can, and gets no picture where it cannot', async (t) => {
  const can = mac(t, { hdr: ['H.mkv'], tonemap: true }); can.played(can.file('H.mkv')); can.played(can.file('S.mkv')); can.stillsSetting(true); await can.offer();
  await can.stills();
  assert.deepEqual(can.did.big, [{ film: 'S.mkv', turned: false }, { film: 'H.mkv', turned: true }]);
  const cannot = mac(t, { hdr: ['H.mkv'], tonemap: false }); cannot.played(cannot.file('H.mkv')); cannot.played(cannot.file('S.mkv')); cannot.stillsSetting(true); await cannot.offer();
  const out = await cannot.stills();
  assert.deepEqual(cannot.did.big, [{ film: 'S.mkv', turned: false }], 'no flat grey picture is made');
  assert.equal(out.length, 1);
});

test('whether a film is HDR is read from its first frame', async () => {
  const { EventEmitter } = require('events');
  const asked = [];
  const says = (text, code = 0) => (cmd, args) => { asked.push([cmd, args]); const p = new EventEmitter(); p.stdout = new EventEmitter(); p.kill = () => {}; setImmediate(() => { if (text) p.stdout.emit('data', Buffer.from(text)); p.emit('close', code); }); return p; };
  assert.equal(await F.isHdr('/films/F.mkv', { spawn: says('color_transfer=smpte2084\n'), ffprobe: 'ffprobe' }), true);
  assert.equal(await F.isHdr('/films/F.mkv', { spawn: says('color_transfer=arib-std-b67\n'), ffprobe: 'ffprobe' }), true);
  assert.equal(await F.isHdr('/films/F.mkv', { spawn: says('color_transfer=bt709\n'), ffprobe: 'ffprobe' }), false);
  assert.equal(await F.isHdr('/films/F.mkv', { spawn: says('color_transfer=unknown\n'), ffprobe: 'ffprobe' }), false);
  assert.equal(await F.isHdr('/films/F.mkv', { spawn: says('', 1), ffprobe: 'ffprobe' }), false, 'ffprobe failed: an ordinary film, as far as anyone knows');
  assert.equal(await F.isHdr('/films/F.mkv', { spawn: () => { throw new Error('no ffprobe'); }, ffprobe: 'ffprobe' }), false);
  const [cmd, args] = asked[0];
  assert.equal(cmd, 'ffprobe'); assert.equal(args[args.length - 1], '/films/F.mkv');
  assert.ok(args.includes('frame=color_transfer'), 'the frame, not the stream: a stream can say "unknown" while its frames say PQ');
  const n = asked.length;
  assert.equal(await F.isHdr('http://example.test/f.mkv', { spawn: says('color_transfer=smpte2084\n'), ffprobe: 'ffprobe' }), false, 'only a file on this Mac is looked at');
  assert.equal(asked.length, n);
});

function bridge() {
  const sent = []; let api;
  vm.runInNewContext(read('preload/preload.js'), { console, process: { platform: 'darwin', argv: [], env: {} }, window: { addEventListener() {} }, require: () => ({ webUtils: {}, webFrame: {},
    contextBridge: { exposeInMainWorld: (_n, a) => { if (a && a.receiver) api = a; } }, ipcRenderer: { send: (...a) => sent.push(JSON.parse(JSON.stringify(a))), invoke() {}, on() {}, removeListener() {} } }) });
  return { api, sent };
}

test('told "off" through the bridge, the app drops the pictures kept for TVs and sends each TV its list again', async (t) => {
  const stills = createStills(); stills.put('lg|' + ID('a'), big(1));
  const b = bridge(), m = mac(t, { stills }); m.played(m.file('A.mkv'));
  b.api.receiver.stillsSetting(true); let [channel, payload] = b.sent.pop();
  assert.equal(channel, 'receiver:stills-setting'); assert.deepEqual(payload, { on: true });
  m.stillsSetting(payload.on); await m.offer();
  assert.equal((await m.stills()).length, 1);
  m.did.announced.length = 0;
  b.api.receiver.stillsSetting(false); [channel, payload] = b.sent.pop(); m.stillsSetting(payload.on);
  assert.equal(stills.size(), 0, 'the pictures kept for TVs go at once');
  assert.deepEqual(m.did.announced, ['lg'], 'and the TV is sent its list again, now without pictures');
  assert.deepEqual(await m.stills(), []);
  m.did.announced.length = 0; m.stillsSetting(false);
  assert.deepEqual(m.did.announced, [], 'told the same again: nothing happens');
});

// The switch: a second one inside the "Continue watching on the TV" row, "With a picture of where you stopped". A row
// of its own does not fit the Settings dialog at 950x560 (test/renderer-layout.test.js draws it and measures).
test('the switch in Settings is on at first; turned off, it is kept, and main is told each time', async () => {
  const w = macWindow({ 'history.recents': () => [], 'receiver.list': () => [], 'receiver.pending': () => [], 'vpnStatus': () => ({ active: false }) }); await w.settle();
  const told = () => w.calls('receiver.stillsSetting').pop(), box = w.el('set-stillstv');
  assert.deepEqual(told(), [true], 'main is told as the window opens');
  w.run('openSettings()'); assert.equal(box.checked, true);
  box.checked = false; box.dispatchEvent({ type: 'change' }); await w.settle();
  assert.deepEqual(told(), [false]); assert.equal(JSON.parse(w.w.localStorage.getItem('spritz-settings')).stillsOnTv, false);
  box.checked = true; w.run('openSettings()'); assert.equal(box.checked, false, 'Settings shows it off the next time');
  assert.equal(w.el('set-continuetv').checked, true, 'the list\'s own switch is not touched by it');
  box.checked = true; box.dispatchEvent({ type: 'change' }); await w.settle();
  assert.deepEqual(told(), [true]); assert.equal(JSON.parse(w.w.localStorage.getItem('spritz-settings')).stillsOnTv, true);
});

test('the picture\'s switch sits in the row of "Continue watching on the TV", under that row\'s own switch', () => {
  const html = read('renderer/index.html');
  const rows = html.split('<div class="setting-row').slice(1).map((r) => r.split('<div class="modal-actions')[0]);
  const row = rows.find((r) => r.includes('id="set-continuetv"'));
  assert.ok(row, 'the row of Continue watching on the TV');
  assert.ok(row.includes('id="set-stillstv"'), 'the second switch is in the same row');
  assert.ok(row.indexOf('id="set-continuetv"') < row.indexOf('id="set-stillstv"'), 'after the row\'s own switch');
  assert.match(row, /With a picture of where you stopped/);
  assert.equal(rows.filter((r) => r.includes('id="set-stillstv"')).length, 1);
  assert.match(row, /id="set-stillstv" aria-label="[^"]{10,}"/, 'named for a screen reader');
});

test('the service is given the round of big pictures by the app', () => {
  const main = read('main/main.js'), a = main.indexOf('    receivers = createReceiverService({'), z = main.indexOf('\n    });', a);
  assert.ok(a > 0 && z > a, 'the place in main.js where the service is made');
  const calls = []; let given = null;
  const ctx = { createReceiverService: (o) => { given = o; return {}; }, path, app: { getPath: () => '/tmp' }, lan: { stills: {}, cancelActive() {} }, castEngine: 'mpv', macName: 'Mac', continueOnTv: true,
    switchReceiverAudio() {}, console, receivers: null, tvOffers: { offer() {}, pictures() {}, stills: (...args) => { calls.push(args); return 'ran'; } } };
  vm.runInNewContext(main.slice(a, z + 8), ctx);
  assert.equal(typeof given.lastStills, 'function');
  const send = () => true;
  assert.equal(given.lastStills('lg', send), 'ran');
  assert.deepEqual(calls, [['lg', send]]);
  assert.equal(given.lan.stills, ctx.lan.stills, 'and the same table the LAN server answers from');
});

// ---- today's TV app ----

test('the TV app as it is today takes the message and does nothing with it', () => {
  const t = tv(); t.run('macAnswers=true');
  const before = t.sent.length;
  assert.doesNotThrow(() => t.msg({ type: 'laststill', id: ID('a'), still: TOKEN }));
  assert.doesNotThrow(() => t.msg({ type: 'laststill', id: ID('a'), still: 'http://elsewhere.test/x.jpg' }));
  t.tick(1000);
  assert.equal(t.sent.length, before, 'it tells the Mac nothing');
});
