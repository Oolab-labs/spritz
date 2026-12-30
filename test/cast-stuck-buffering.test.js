'use strict';
// A Chromecast that says BUFFERING for good, a second into the film, with the connection open and film waiting for
// it (Android TV Chromecast from Windows, 2026-12-30: 14 of about 40 starts and seeks). Nothing was dropped, so no
// recovery ran and the viewer sat on a spinner. src/main/cast-stuck.js notices; main pauses and plays, then re-casts.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { execFileSync } = require('child_process');
const createLan = require('../src/main/lanserver');
const { macApp } = require('./helpers/mac-app');
const { tool } = require('./helpers/ffmpeg');
const { castStuckWatch } = require('../src/main/cast-stuck');
const ffmpeg = tool('ffmpeg');

function watch() {
  let now = 0; const w = castStuckWatch({ now: () => now });
  return (sec, state, cur, quietMs = 60000) => { now = sec * 1000; return w.note({ state, cur, quietMs }); };
}

test('stuck on BUFFERING after playing: a nudge, and then the film again', () => {
  const at = watch();
  at(0, 'PLAYING', 60);
  assert.deepEqual([1, 4, 7].map((s) => at(s, 'BUFFERING', 60.2)), [null, null, 'nudge']);
  at(7.5, 'PAUSED', 60.2);
  assert.deepEqual([8, 11, 14].map((s) => at(s, 'BUFFERING', 60.2)), [null, null, 'resend']);
});

test('stuck in the first seconds of a stream: helped at once, and twice before the film is sent again', () => {
  const at = watch(); at(0, 'PLAYING', 0.2);
  assert.deepEqual([1, 2.6].map((s) => at(s, 'BUFFERING', 0.3)), [null, 'nudge']); at(3, 'PAUSED', 0.3);
  assert.deepEqual([4, 5.6].map((s) => at(s, 'BUFFERING', 0.4)), [null, 'nudge']); at(6, 'PAUSED', 0.4);
  assert.deepEqual([7, 9, 13.1].map((s) => at(s, 'BUFFERING', 0.4)), [null, null, 'resend']);
});

// On the real TV the first BUFFERING came while it was still taking film, and the count began a report or two late.
test('at the start the wait counts from the first BUFFERING, and help waits until the TV has stopped taking film', () => {
  const at = watch(); at(0, 'PLAYING', 0);
  assert.equal(at(1, 'BUFFERING', 0.6, 0), null); assert.equal(at(1.8, 'BUFFERING', 0.6, 300), null);
  assert.equal(at(2.6, 'BUFFERING', 0.6, 1100), 'nudge');
  const slow = watch(); slow(0, 'PLAYING', 0);
  for (let s = 1; s < 60; s++) assert.equal(slow(s, 'BUFFERING', 0.6, 0), null, 'it is waiting for us');
});

test('a TV with nothing to read yet is waiting for us, however long', () => {
  const at = watch(); at(0, 'PLAYING', 60);
  for (let s = 1; s < 200; s += 3) assert.equal(at(s, 'BUFFERING', 60, 0), null);
});

test('a TV on a slow link, which takes film every ten seconds, is not sent it again', () => {
  const at = watch(); at(0, 'PLAYING', 60);
  for (let s = 1; s < 200; s++) assert.notEqual(at(s, 'BUFFERING', 60, (s % 10) * 1000), 'resend');
});

test('a film still being opened, one that plays and one that is paused are left alone', () => {
  const at = watch();
  for (let s = 0; s < 60; s += 3) assert.equal(at(s, 'BUFFERING', 0), null, 'opening');
  for (let s = 60; s < 120; s += 3) assert.equal(at(s, 'PLAYING', s), null, 'playing');
  for (let s = 120; s < 180; s += 3) assert.equal(at(s, 'PAUSED', 120), null, 'paused');
});

test('a TV that only twitches after the nudge gets the film again; one that played on starts afresh', () => {
  for (const [to, want] of [[61.4, 'resend'], [300, 'nudge']]) {
    const at = watch();
    at(0, 'PLAYING', 60); at(1, 'BUFFERING', 60); assert.equal(at(6, 'BUFFERING', 60), 'nudge');
    at(7, 'PLAYING', to); at(8, 'BUFFERING', to);
    assert.equal(at(15, 'BUFFERING', to), want);
  }
});

// The whole app, with a film on Google Cast that got to 2400 s. The stand-in server says whether film is waiting.
async function stuck({ quietMs = 60000 } = {}) {
  const m = await macApp(); await m.open(5); await m.device('Cast TV'); await m.castAnswers();
  m.main('lan').castQuietMs = () => quietMs;
  for (const what of ['pause', 'play']) m.tv[what] = () => m.tv.told.push(what);
  await m.castPlays(2400); m.tv.told.splice(0);
  m.status = (state) => m.tv.emit('status', { playerState: state, currentTime: 2400 - m.main('lan.castOrigin()') });
  m.says = async (state, sec) => { for (let i = 0; i < sec; i++) { m.status(state); await m.pass(1000); } };
  return m;
}

test('the app pauses and plays a stuck TV, and sends the film again from the same place if that fails', async () => {
  const m = await stuck();
  await m.says('BUFFERING', 7); assert.deepEqual(m.tv.told, ['pause', 'play']);
  await m.says('BUFFERING', 8); assert.deepEqual(m.tv.told, ['pause', 'play', 'load 2400']);
  m.end();
});

test('the app asks a TV that stalls at the start again, without waiting for the next poll', async () => {
  const m = await stuck(); let asked = 0; m.main('cast').refresh = () => { asked++; };
  m.tv.emit('status', { playerState: 'PLAYING', currentTime: 0.2 }); m.tv.emit('status', { playerState: 'BUFFERING', currentTime: 0.3 });
  await m.pass(1700); assert.equal(asked, 1);
  m.tv.emit('status', { playerState: 'BUFFERING', currentTime: 0.3 }); assert.deepEqual(m.tv.told, ['pause']);
  m.end();
});

test('the app\'s own Pause is not taken for the viewer\'s: the film is still sent again', async () => {
  const m = await stuck();
  await m.says('BUFFERING', 6); m.status('PAUSED');
  assert.equal(m.main('!!castMkv.paused'), false);
  await m.says('BUFFERING', 9); assert.equal(m.tv.told.at(-1), 'load 2400');
  m.end();
});

test('a viewer who pauses a stuck TV is obeyed', async () => {
  const m = await stuck();
  await m.says('BUFFERING', 4);
  await m.click(m.el('playpause')); await m.settle();
  await m.says('BUFFERING', 20);
  assert.deepEqual(m.tv.told, ['pause']);
  m.end();
});

test('a slow torrent is left to catch up', async () => {
  const m = await stuck({ quietMs: 0 });
  await m.says('BUFFERING', 60); assert.deepEqual(m.tv.told, []);
  m.end();
});

test('a TV that never gets going is given up on, and the film comes back here', async () => {
  const m = await stuck();
  for (let i = 0; i < 4 && m.main('castEngine') === 'chromecast'; i++) {
    await m.says('BUFFERING', 15); if (m.tv.answer) await m.castAnswers(); await m.castPlays(2400);
  }
  assert.equal(m.tv.told.filter((t) => t.startsWith('load')).length, 3);
  assert.equal(m.main('castEngine'), 'mpv');
  m.end();
});

// The real server and ffmpeg. The film is larger than what the connection itself can hold.
test('film counts as waiting for the TV for as long as the TV takes none of it', { timeout: 60000, skip: !ffmpeg && 'ffmpeg not installed' }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-held-')), input = path.join(root, 'film.mkv'), lan = createLan({});
  let res = null;
  t.after(() => { if (res) res.destroy(); lan.teardown(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10 }); });
  execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=gray:size=640x360:rate=25,noise=alls=100:allf=t', '-t', '8', '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '4', '-pix_fmt', 'yuv420p', input]);
  assert.ok(fs.statSync(input).size > 30e6, 'the film is large enough: ' + fs.statSync(input).size);
  const url = await new Promise((done) => lan.serveMkv(input, { audioTrack: 0 }, done)), wait = (ms) => new Promise((done) => setTimeout(done, ms));
  assert.equal(lan.castQuietMs(), 0, 'nobody has asked for it yet');
  res = await new Promise((done, fail) => http.get(url, done).on('error', fail));
  for (let i = 0; i < 60 && lan.castQuietMs() < 3000; i++) await wait(250);
  assert.ok(lan.castQuietMs() >= 3000, 'the TV takes nothing');
  res.resume(); await wait(300);
  assert.ok(lan.castQuietMs() < 1000, 'it is taking film again: ' + lan.castQuietMs());
});

// A 20 s film stuck on the real TV and was not helped: all of it had been sent, so none was "waiting" (2026-12-30).
test('a film that has all been sent counts too, and not while it is being asked for again', { timeout: 60000, skip: !ffmpeg && 'ffmpeg not installed' }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-sent-')), input = path.join(root, 'film.mkv'), lan = createLan({});
  t.after(() => { lan.teardown(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10 }); });
  execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10', '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', input]);
  const url = await new Promise((done) => lan.serveMkv(input, { audioTrack: 0 }, done)), wait = (ms) => new Promise((done) => setTimeout(done, ms));
  await new Promise((done, fail) => http.get(url, (res) => { res.resume(); res.on('end', done); }).on('error', fail));
  await wait(600); assert.ok(lan.castQuietMs() >= 500, 'sent, and nothing since: ' + lan.castQuietMs());
  const again = await new Promise((done, fail) => http.get(url, done).on('error', fail)); assert.ok(lan.castQuietMs() < 500, 'a new request starts afresh'); again.destroy();
});
