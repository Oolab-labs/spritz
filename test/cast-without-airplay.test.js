'use strict';
// Casting where there is no AirPlay: Windows, or a Mac whose AirPlay add-on did not load.
//
// When a film opens, main.js prepares a stream of it for AirPlay: for an MKV an ffmpeg remux of the whole film, or
// a 1080p transcode of it, beside local playback. With no AirPlay that work is for a route that does not exist.
// But the page shows its one Cast button only once main says the film is "castable", and that word came out
// of the same preparation: skip one and the button for Google Cast, DLNA and Spritz TVs is gone as well.
// So with no add-on main prepares nothing for a local file or a torrent and says "castable" at once; each of the
// three routes makes its own stream when picked, as it always did.
// The whole app runs (helpers/mac-app.js): the page, the preload and all of main.js. The test is mpv, the TVs,
// the server the TVs read the film from, and the viewer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macApp } = require('./helpers/mac-app');
const { castableUnprepared } = require('../src/main/castable-unprepared');

const HLS = 'http://mac/hls/film.m3u8'; // what the shared server makes for AirPlay from an MKV
const TORRENT = 'http://localhost:4000/webtorrent/' + 'a'.repeat(40) + '/Film.mkv';
const castButton = (m) => !m.el('cast').classList.contains('hidden');
async function app(t, opts) { const m = await macApp(opts); t.after(m.end); return m; }
async function opened(t, opts) { const m = await app(t, opts); await m.open(60); return m; }
// A house with no Spritz TV: a paired one keeps the Cast button up by itself, whatever main says of the film.
async function noSpritzTv(m) { for (const id of Object.keys(m.tvs)) delete m.tvs[id]; m.svc.emit('targets', []); await m.settle(); return m; }
const NO_AIRPLAY = { airplay: false };
const WINDOWS = { airplay: false, platform: 'win32', file: 'C:\\Films\\My Film.mkv' };

// ---- which sources need nothing prepared

test('a file on this computer and a torrent can be cast as they are; a web address cannot', () => {
  for (const platform of ['darwin', 'win32']) {
    assert.equal(castableUnprepared(TORRENT, platform), true);
    assert.equal(castableUnprepared('http://127.0.0.1:51234/webtorrent/abc/E01.mp4', platform), true);
    assert.equal(castableUnprepared('/Films/Film.mkv', platform), true);
    for (const web of ['https://films.example/film.mp4', 'http://films.example/film.mkv', 'http://192.168.1.9:8080/x.ts', 'rtsp://cam/1', 'magnet:?xt=urn:btih:abc', '', null, undefined]) {
      assert.equal(castableUnprepared(web, platform), false, String(web));
    }
  }
  assert.equal(castableUnprepared('file:///Films/a%20b.mkv', 'darwin'), true);
  assert.equal(castableUnprepared('/Films/100% Wolf.mkv', 'darwin'), true, 'a plain path is not percent-encoded: a lone % is part of the name');
  for (const file of ['C:\\Films\\Film.mkv', 'c:/Films/Film.mkv', '\\\\nas\\films\\Film.mkv', 'file:///C:/Films/a%20b.mkv', 'C:\\Films\\100% Wolf.mkv']) {
    assert.equal(castableUnprepared(file, 'win32'), true, file);
    assert.equal(castableUnprepared(file, 'darwin'), file.startsWith('file:') ? true : false, file + ' on the Mac');
  }
});

test('a film is named by its own file name on both systems; only a file: address is decoded', () => {
  const { sourceName, sourceFilePath } = require('../src/main/source-path');
  assert.equal(sourceName('C:\\Films\\100% Wolf.mkv', 'win32'), '100% Wolf.mkv');
  assert.equal(sourceName('\\\\nas\\films\\Movie%20Night.mkv', 'win32'), 'Movie%20Night.mkv');
  assert.equal(sourceName('file:///C:/Films/a%20b.mkv', 'win32'), 'a b.mkv');
  assert.equal(sourceFilePath('file:///C:/Films/a%20b.mkv', 'win32'), 'C:\\Films\\a b.mkv');
  assert.equal(sourceName('/Films/Movie%20Night.mkv', 'darwin'), 'Movie%20Night.mkv');
  assert.equal(sourceName('file:///Films/a%20b.mkv', 'darwin'), 'a b.mkv');
  for (const p of ['darwin', 'win32']) assert.equal(sourceName('https://films.example/a%20b.mp4?x=1', p), 'a b.mp4');
});

// ---- with AirPlay: as it was

test('with AirPlay, opening an MKV prepares its stream, and the Cast button waits for it', async (t) => {
  const m = await noSpritzTv(await app(t)); m.hold('hls'); await m.open(60);
  assert.deepEqual([m.run('castable'), castButton(m), m.main('castUrl')], [false, false, null], 'not before the stream is there');
  await m.release();
  assert.deepEqual([m.run('castable'), castButton(m), m.main('castUrl')], [true, true, HLS]);
  assert.ok(m.served.has(HLS));
  await m.airplayOn(); await m.airplayPlays(65);
  assert.deepEqual(m.screens(), ['AirPlay']);
});

// ---- without it

test('without AirPlay, opening an MKV prepares nothing, and the Cast button is there', async (t) => {
  const m = await noSpritzTv(await app(t, NO_AIRPLAY)); await m.open(60);
  assert.equal(m.main('apAddon'), null);
  assert.deepEqual([...m.served], [], 'no stream was made for a route that does not exist');
  assert.deepEqual([m.run('castable'), castButton(m), m.main('castUrl')], [true, true, null]);
  assert.deepEqual(m.screens(), ['Mac']);
});

test('without AirPlay the button does not wait for anything: it is there as soon as the film is open', async (t) => {
  const m = await noSpritzTv(await app(t, NO_AIRPLAY)); m.hold('hls'); await m.open(60);
  assert.deepEqual([m.run('castable'), castButton(m)], [true, true]);
});

for (const [what, opts] of [['without AirPlay', NO_AIRPLAY], ['as on Windows, from C:\\Films', WINDOWS]]) {
  test(what + ': Google Cast takes the film, at its place', async (t) => {
    const m = await opened(t, opts);
    await m.device('Cast TV'); await m.castAnswers(); await m.castPlays(65);
    assert.deepEqual([m.screens(), m.tv.told, m.tv.url], [['Google Cast'], ['load 60'], 'http://mac/mkv/film']);
    await m.click(m.el('cast-stop')); await m.settle();
    assert.deepEqual([m.screens(), m.main('castEngine')], [[], 'mpv'], 'and Stop brings it back, paused');
    assert.equal(Math.round(m.film.at), 65);
  });

  test(what + ': a DLNA TV takes the film, the file as it is', async (t) => {
    const m = await opened(t, opts);
    await m.device('Dlna TV'); await m.dlnaAnswers(); await m.dlnaPlays(65);
    assert.deepEqual([m.screens(), m.dl.told, m.dl.url], [['DLNA'], ['load 60'], 'http://mac/file/film.mkv']);
  });

  test(what + ': a Spritz TV takes the film', async (t) => {
    const m = await opened(t, opts);
    await m.spritz('Den'); await m.ready(); await m.plays('den', 65);
    assert.deepEqual([m.screens(), m.told], [['Den'], [['den', 'load', 60]]]);
    assert.equal(m.streams.length, 1, 'its own stream, made when it was picked');
    assert.deepEqual([...m.served], [], 'and still nothing made for AirPlay');
  });

  test(what + ': from one screen to another, the film moves', async (t) => {
    const m = await opened(t, opts);
    await m.device('Dlna TV'); await m.dlnaAnswers(); await m.dlnaPlays(120);
    await m.device('Cast TV'); await m.castAnswers(); await m.castPlays(125);
    assert.deepEqual([m.screens(), m.tv.told], [['Google Cast'], ['load 120']]);
    await m.spritz('Den'); await m.ready(); await m.plays('den', 130);
    assert.deepEqual(m.screens(), ['Den']);
  });
}

test('as on Windows: the TV is told the film\'s name, not the path of its folder', async (t) => {
  const m = await opened(t, WINDOWS);
  assert.equal(m.main('lastCastTitle'), 'My Film.mkv');
  assert.equal(m.film.file, 'C:\\Films\\My Film.mkv', 'mpv was given the file as Windows names it');
});

test('without AirPlay, a torrent can be cast at once, and nothing asks again every three seconds', async (t) => {
  const m = await noSpritzTv(await app(t, { ...NO_AIRPLAY, file: TORRENT })); await m.open(60);
  assert.deepEqual([m.run('castable'), castButton(m), m.main('castUrl'), m.main('castResolveRetry')], [true, true, null, null]);
  assert.deepEqual([...m.served], []);
  await m.device('Dlna TV'); await m.dlnaAnswers(); await m.dlnaPlays(65);
  assert.deepEqual([m.screens(), m.dl.url], [['DLNA'], 'http://mac/dlna/Film.mkv']);
});

test('without AirPlay, a film from the web still gives Google Cast its address', async (t) => {
  const file = 'https://films.example/film.mp4', m = await opened(t, { ...NO_AIRPLAY, file });
  assert.deepEqual([m.run('castable'), m.main('castUrl')], [true, file]);
  await m.device('Cast TV'); await m.castAnswers();
  assert.deepEqual([m.screens(), m.tv.url], [['Google Cast'], file]);
});

test('without AirPlay, what no route can read is still not offered', async (t) => {
  const m = await noSpritzTv(await app(t, { ...NO_AIRPLAY, file: 'http://films.example/film.mkv' })); await m.open(60);
  assert.deepEqual([m.run('castable'), castButton(m), m.main('castUrl')], [false, false, null]);
});

test('without AirPlay, the next film is castable when it opens, and the last one is forgotten at home', async (t) => {
  const m = await noSpritzTv(await app(t, NO_AIRPLAY)); await m.open(60);
  m.run("routeSource('/Other.mkv')"); await m.settle(); await m.pass(1500);
  assert.deepEqual([m.run('castable'), castButton(m)], [true, true]);
  await m.device('Dlna TV'); await m.dlnaAnswers();
  assert.deepEqual(m.screens(), ['DLNA']);
  await m.click(m.el('cast-stop')); await m.settle();
  m.run('stop()'); await m.settle();
  assert.equal(m.el('home').classList.contains('hidden'), false, 'home');
  // A film from the web that no TV can play: the "castable" of the film before it must not be left standing.
  m.run("routeSource('http://films.example/film.mkv')"); await m.settle(); await m.pass(1500);
  assert.equal(m.run('castable'), false);
});

// A film that ended on a TV: the next one goes to that TV when main says it can be cast, which is now at once.
const ONE = TORRENT.replace('Film.mkv', 'E1.mp4'), TWO = TORRENT.replace('Film.mkv', 'E2.mp4');
for (const [tv, pick, answer, url] of [
  ['a DLNA TV', (m) => m.device('Dlna TV'), (m) => m.dlnaAnswers(), (m) => m.dl.url],
  ['a Google Cast TV', (m) => m.device('Cast TV'), (m) => m.castAnswers(), (m) => m.tv.url]
]) {
  test('without AirPlay, the next episode follows the last one to ' + tv, async (t) => {
    const m = await opened(t, { ...NO_AIRPLAY, file: ONE });
    await pick(m); await answer(m);
    assert.notEqual(m.run('engine'), 'mpv', 'the first one is on the TV');
    m.run("leaveCastForNext(); routeSource('" + TWO + "', false, { autoNext: true })"); await m.settle(); await m.pass(500);
    await answer(m); await m.settle();
    assert.notEqual(m.run('engine'), 'mpv', 'and so is the next');
    assert.match(url(m), tv === 'a DLNA TV' ? /E2\.mp4$/ : /^http:\/\/mac\/mkv\/film$/);
    assert.equal(m.main('mpvLastUrl'), TWO);
  });
}

test('without AirPlay the next episode goes to the TV in the audio language picked for the show', async (t) => {
  const tracks = [{ type: 'audio', id: 1, lang: 'en', selected: true }, { type: 'audio', id: 2, lang: 'fr' }];
  const m = await app(t, { ...NO_AIRPLAY, file: '/Show/Show.S01E01.mkv', tracks }); await m.open(60);
  await m.click(m.el('menu-audio').querySelectorAll('li[data-track]').find((li) => li.dataset.track === '2')); await m.settle();
  await m.device('Cast TV'); await m.castAnswers(); assert.equal(m.main('savedAid'), '2');
  const loads = m.tv.told.length;
  m.run("castAdvanceHost = 'cast-1'; exitChromecast(); routeSource('/Show/Show.S01E02.mkv', true)"); await m.settle(); await m.pass(2000);
  assert.ok(m.tv.told.slice(loads).some((x) => x.startsWith('load')), 'it goes to the TV by itself');
  assert.equal(m.main('savedAid'), '2');
});
