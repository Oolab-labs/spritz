'use strict';
// The audio language picked while a show plays on the Spritz TV app, and the next episode. Measured on the LG 2026-12-23:
// French picked on the TV, or in the Mac's menu during the cast, and the next episode was back in English. The pick was
// never saved (only one made in the Mac's own player was), and the next episode was sent with the track the Mac's player
// opens every file on. The whole app runs: the window over the preload over main.js. The test is mpv, the TV, the
// server that makes its stream, and a folder with two episodes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { macApp } = require('./helpers/mac-app');

const AUDIO = [{ idx: 0, lang: 'eng', name: 'English' }, { idx: 1, lang: 'fre', name: 'French' }, { idx: 2, name: 'Commentary' }];
const MPV = [{ type: 'audio', id: 1, lang: 'eng', selected: true }, { type: 'audio', id: 2, lang: 'fre' }, { type: 'audio', id: 3 }]; // the same three, as mpv lists them
// The episodes are real files in a real folder of the computer the suite runs on, named as that computer names them. On
// Windows that is "C:\…\Show.S01E01.mkv", which the Mac's app does not take for a file at all: there the Windows app runs.
const HERE = process.platform === 'win32' ? 'win32' : 'darwin';
async function show(t, audio = AUDIO, tracks = null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'show-')), e1 = path.join(dir, 'Show.S01E01.mkv'), e2 = path.join(dir, 'Show.S01E02.mkv');
  fs.writeFileSync(e1, ''); fs.writeFileSync(e2, '');
  const m = await macApp({ file: e1, audio, tracks, platform: HERE }); t.after(() => { m.end(); fs.rmSync(dir, { recursive: true, force: true }); });
  return Object.assign(m, { dir, e2 });
}
async function onDen(t, audio) { const m = await show(t, audio); await m.open(60); await m.spritz('Den'); await m.ready(); await m.plays('den', 65); return m; }
const stream = (m) => m.streams[m.streams.length - 1];
// The TV has the new stream and plays it where it was: only then is the change the viewer's choice.
async function changed(m) { await m.ready(); await m.plays('den', 66); }
async function nextEpisode(m) {
  m.svc.emit('episode', { receiverId: 'den', dir: 'next', go: true, req: 1 }); await m.settle();
  // The folder is a real one, and main.js reads it off this thread (fs.promises.readdir). Its answer comes when the disk
  // gives it, not within some number of turns of this loop: on a busy machine it came after the check below had been
  // made. So it is waited for in real time, two seconds at the most, before the app's own clock moves on.
  for (let i = 0; i < 200 && m.run('currentLocalPath') !== m.e2; i++) { await new Promise((r) => setTimeout(r, 10)); await m.settle(); }
  await m.pass(1500);
  assert.equal(m.run('currentLocalPath'), m.e2); await m.ready();
}

test('picked on the TV: saved for the show, and the next episode starts in it', async (t) => {
  const m = await onDen(t); assert.equal(stream(m).audio, 0, 'the first episode opens in English');
  await m.tvAudio('den', 1); await changed(m);
  assert.equal(stream(m).audio, 1, 'French, now');
  assert.deepEqual(m.prefs[m.dir], { audioLang: 'fre' });
  await nextEpisode(m);
  assert.equal(stream(m).asked.file, m.e2); assert.equal(stream(m).audio, 1, 'the next episode is in French');
  assert.equal(stream(m).asked.opts.audioLang, 'fre', 'asked for by its language, whatever track the Mac\'s player is on');
});

test('picked in the Mac\'s menu while it plays on the TV: the same', async (t) => {
  const m = await onDen(t);
  m.tvs.den.playback.tracks = { audio: [{ id: 'source-audio-0', title: 'English', lang: 'eng', selected: true }, { id: 'source-audio-1', title: 'French', lang: 'fre' }], subtitles: [] };
  m.svc.emit('targets', m.svc.targets()); await m.settle();
  await m.click(m.el('menu-audio').querySelectorAll('li').find((li) => /French|fre/i.test(li.textContent))); await m.settle(); await changed(m);
  assert.deepEqual(m.prefs[m.dir], { audioLang: 'fre' });
  await nextEpisode(m); assert.equal(stream(m).audio, 1);
});

test('nothing is saved until the TV plays the new track, or for a track with no language', async (t) => {
  const m = await onDen(t); await m.tvAudio('den', 1); await m.ready();
  assert.deepEqual(m.prefs[m.dir] || {}, {}, 'the TV has the new stream, but has not played it');
  await m.pass(31000);
  assert.deepEqual([m.prefs[m.dir] || {}, m.main('receiverPlan.selectedAudio')], [{}, 0], 'it never played: the TV is back on English, and nothing is saved');
  await m.plays('den', 66); await m.tvAudio('den', 1); await changed(m); await m.tvAudio('den', 2); await changed(m);
  assert.equal(stream(m).audio, 2); assert.deepEqual(m.prefs[m.dir], { audioLang: 'fre' }, 'Commentary has no language to keep');
});

test('a language saved earlier, and an episode that has no such track: it opens as before', async (t) => {
  const m = await show(t, [{ idx: 0, lang: 'eng' }, { idx: 1, lang: 'spa' }], [{ type: 'audio', id: 1, lang: 'eng', selected: true }, { type: 'audio', id: 2, lang: 'spa' }]); m.prefs[m.dir] = { audioLang: 'fre' };
  await m.open(60); await m.spritz('Den'); await m.ready();
  assert.equal(stream(m).audio, 0);
});

test('a track picked by hand in the Mac\'s own player goes to the TV as it is, whatever was saved', async (t) => {
  // mpv reads the same three tracks; the saved language has put it on French, and the viewer picks the one with no language.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'show-')), e1 = path.join(dir, 'Show.S01E01.mkv'); fs.writeFileSync(e1, '');
  const m = await macApp({ file: e1, audio: AUDIO, platform: HERE, tracks: [{ type: 'audio', id: 1, lang: 'eng', selected: true }, { type: 'audio', id: 2, lang: 'fre' }, { type: 'audio', id: 3 }] });
  t.after(() => { m.end(); fs.rmSync(dir, { recursive: true, force: true }); });
  m.prefs[dir] = { audioLang: 'fre' }; await m.open(60);
  assert.equal(m.mpvSet.aid, '2', 'the Mac plays the saved language');
  await m.click(m.el('menu-audio').querySelectorAll('li').find((li) => li.dataset.track === '3')); await m.settle();
  await m.spritz('Den'); await m.ready();
  assert.equal(stream(m).audio, 2);
});

test('with nothing picked here, a film sent to the TV starts in the show\'s saved language', async (t) => {
  const m = await show(t); m.prefs[m.dir] = { audioLang: 'fre' }; // the Mac's player names its tracks 'en' and 'fr' here
  await m.open(60); await m.spritz('Den'); await m.ready();
  assert.equal(stream(m).audio, 1);
});

test('the film sent again after a pick on the TV keeps that language', async (t) => {
  const m = await onDen(t); await m.tvAudio('den', 1); await changed(m);
  await m.empties('den'); await m.spritz('Den'); await m.ready();
  assert.equal(stream(m).audio, 1);
});

test('another show opened on the Mac before the TV plays the new track: nothing is saved, for either', async (t) => {
  const m = await onDen(t); const other = fs.mkdtempSync(path.join(os.tmpdir(), 'other-')), film = path.join(other, 'Other.S01E01.mkv'); fs.writeFileSync(film, '');
  t.after(() => fs.rmSync(other, { recursive: true, force: true }));
  await m.tvAudio('den', 1); await m.ready();
  m.run('routeSource(' + JSON.stringify(film) + ')'); await m.settle(); await m.pass(1500); await m.plays('den', 66);
  assert.deepEqual([m.prefs[m.dir] || {}, m.prefs[other] || {}], [{}, {}]);
});

// mpv and the server's probe can name one language differently (mpv 'fr', ffprobe 'fre', for the same MKV).
test('saved as fr by the Mac\'s own player, picked again on the TV as fre: the Mac\'s player still finds it', async (t) => {
  const m = await show(t); await m.open(60);
  await m.click(m.el('menu-audio').querySelectorAll('li').find((li) => li.dataset.track === '2')); await m.settle();
  assert.deepEqual(m.prefs[m.dir], { audioLang: 'fr' });
  await m.spritz('Den'); await m.ready(); await m.plays('den', 65); assert.equal(stream(m).audio, 1, 'the TV starts on the track the Mac plays');
  await m.tvAudio('den', 0); await changed(m); await m.tvAudio('den', 1); await changed(m);
  assert.deepEqual(m.prefs[m.dir], { audioLang: 'fre' });
  await m.empties('den'); m.run('stop()'); await m.settle();
  m.run('routeSource(' + JSON.stringify(m.e2) + ')'); await m.settle(); await m.pass(1500);
  assert.equal(m.mpvSet.aid, '2', 'the next episode on the Mac alone is in French');
});

test('saved as fr by the Mac\'s own player on an earlier day: a film sent to the TV starts in French', async (t) => {
  const m = await show(t); m.prefs[m.dir] = { audioLang: 'fr' };
  await m.open(60); await m.spritz('Den'); await m.ready();
  assert.equal(stream(m).audio, 1);
});

test('word of a pick is taken only from the TV that has the film, and only while it has it', async (t) => {
  const m = await onDen(t);
  await m.emit('receiver.onEvent', { type: 'audio-choice', receiverId: 'lounge', lang: 'spa' });
  await m.empties('den'); await m.emit('receiver.onEvent', { type: 'audio-choice', receiverId: 'den', lang: 'spa' });
  assert.deepEqual(m.prefs[m.dir] || {}, {});
});

test('a track picked by hand on the Mac, then French picked on the TV: sent again, the film follows the TV\'s pick', async (t) => {
  const m = await show(t, AUDIO, MPV); await m.open(60);
  await m.click(m.el('menu-audio').querySelectorAll('li').find((li) => li.dataset.track === '3')); await m.settle();
  await m.spritz('Den'); await m.ready(); await m.plays('den', 65); assert.equal(stream(m).audio, 2);
  await m.tvAudio('den', 1); await changed(m); await m.empties('den');
  await m.spritz('Den'); await m.ready();
  assert.equal(stream(m).audio, 1);
});

