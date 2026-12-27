'use strict';
// Everyday faults of a film on a TV, found in the rc.21 audit. The whole app runs (helpers/mac-app.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { macApp, LENGTH } = require('./helpers/mac-app');

const note = (m) => m.el('handback').classList.contains('hidden') ? null : m.el('handback-text').textContent;
const icon = (m) => ['play', 'pause', 'replay'].find((n) => !m.el('playpause').querySelector('.' + n).classList.contains('hidden'));
const ROUTES = {
  'Google Cast': { on: async (m) => { await m.device('Cast TV'); await m.castAnswers(); }, plays: (m, at) => m.castPlays(at), ends: async (m) => { await m.castPlays(LENGTH - 1); m.tv.emit('ended'); await m.settle(); } },
  DLNA: { on: async (m) => { await m.device('Dlna TV'); await m.dlnaAnswers(); }, plays: (m, at) => m.dlnaPlays(at) },
  AirPlay: { on: (m) => m.airplayOn(), plays: (m, at) => m.airplayPlays(at) }
};
async function onTv(name, at = 2400, opts) {
  const m = await macApp(opts); await m.open(5); await ROUTES[name].on(m); await ROUTES[name].plays(m, at);
  assert.deepEqual(m.screens(), [name]);
  return m;
}

for (const name of Object.keys(ROUTES)) {
  test(name + ': another film opened here plays here, says nothing about the TV, and can be paused', async () => {
    const m = await onTv(name);
    m.run("routeSource('/Other.mkv')"); await m.settle(); await m.pass(2000);
    assert.equal(m.film.file, '/Other.mkv'); assert.deepEqual(m.screens(), ['Mac']);
    assert.equal(note(m), null); assert.equal(icon(m), 'pause'); assert.equal(m.run('st.paused'), false);
    await m.click(m.el('playpause')); await m.settle();
    assert.equal(m.film.paused, true, 'one press pauses it');
    m.end();
  });

  test(name + ': an arrow key steps from the place on the TV', async () => {
    const m = await onTv(name), asked = [];
    m.run('var __seek = remoteSeek; remoteSeek = (t) => { __asked.push(t); __seek(t); }'.replace('__asked', 'globalThis.__asked = globalThis.__asked || []; globalThis.__asked'));
    const from = m.run('lastRemoteAt'); assert.ok(from >= 2400);
    m.run('seekBy(-10)'); m.run('seekBy(-10)');
    asked.push(...m.run('globalThis.__asked'));
    assert.ok(Math.abs(asked[0] - (from - 10)) < 0.01, 'back 10 s, not to where the cast began: ' + asked[0]);
    assert.ok(Math.abs(asked[1] - (from - 20)) < 0.01, 'a second press adds up: ' + asked[1]);
    m.end();
  });
}

// What the TV was asked for, whichever control asked.
const listen = (m) => m.run('globalThis.asked = []; { const go = remoteSeek; remoteSeek = (t) => { asked.push(Math.round(t)); go(t); }; }');
const scrub = async (m, to) => { const bar = m.el('seek'); bar.value = String(to); bar.dispatchEvent({ type: 'change' }); await m.settle(); };
for (const name of Object.keys(ROUTES)) {
  test(name + ': an arrow key right after the seek bar steps from where the bar was put', async () => {
    const m = await onTv(name); listen(m);
    m.run('seekBy(10)'); await scrub(m, 600); await m.pass(300); m.run('seekBy(10)');
    const at = m.run('asked'); assert.deepEqual([...at].slice(1), [600, 610]);
    m.end();
  });
  if (name !== 'AirPlay') // the stand-in AirPlay TV is at the new place at once
  test(name + ': key presses seconds apart add up while the TV still reports the old place', async () => {
    const m = await onTv(name); listen(m); const from = m.run('lastRemoteAt');
    m.run('seekBy(10)'); await m.pass(2000); m.run('updateRemoteTime(' + (from + 2) + ', st.duration)'); m.run('seekBy(10)');
    assert.deepEqual([...m.run('asked')], [Math.round(from + 10), Math.round(from + 20)]);
    m.end();
  });
  test(name + ': once the TV is where it was sent, steps are from its own place again', async () => {
    const m = await onTv(name); listen(m);
    await scrub(m, 600); m.run('updateRemoteTime(597, st.duration); updateRemoteTime(608, st.duration); seekBy(10)');
    assert.deepEqual([...m.run('asked')], [600, 618]);
    m.end();
  });
}

test('Replay after a film finished on Google Cast opens it again here, from the start', async () => {
  const m = await onTv('Google Cast'); await ROUTES['Google Cast'].ends(m);
  for (let i = 0; i < 200 && icon(m) !== 'replay'; i++) { await new Promise((r) => setTimeout(r, 10)); await m.settle(); } // what follows is looked up on the real disk
  assert.equal(icon(m), 'replay'); assert.equal(m.film.file, null, 'mpv let go of it when the cast began');
  await m.click(m.el('playpause')); await m.settle(); await m.pass(1000);
  assert.equal(m.film.file, '/Film.mkv'); assert.equal(m.film.paused, false); assert.ok(m.film.at < 5);
  assert.equal(icon(m), 'pause');
  m.end();
});

for (const file of ['/100% Wolf.mkv', '/Movie%20Night.mkv']) {
  test('a film called ' + file.slice(1) + ' reaches Google Cast and DLNA under its own name', async () => {
    for (const name of ['Google Cast', 'DLNA']) {
      const m = await onTv(name, 100, { file });
      assert.equal(m.main('lastCastTitle'), file.slice(1));
      m.end();
    }
  });
}

test('a paused Google Cast whose stream is dropped waits for Play, and then carries on from its place', async () => {
  const m = await onTv('Google Cast'), loads = () => m.told0().length;
  m.told0 = () => m.tv.told.filter((t) => t.startsWith('load'));
  const sent = []; const load = m.tv.load; m.tv.load = function (h, media, cb) { sent.push(!!media.paused); return load.call(this, h, media, cb); };
  const origin = m.main('lan.castOrigin()');
  m.tv.emit('status', { playerState: 'PAUSED', currentTime: 2400 - origin }); await m.settle();
  const n = loads();
  m.main("recoverCast('the receiver closed the connection')"); await m.pass(40000);
  assert.equal(loads(), n, 'nobody is watching: nothing is played');
  await m.click(m.el('playpause')); // the window's own button may still say Pause: the TV remote paused it
  if (loads() === n) await m.click(m.el('playpause'));
  await m.pass(2000);
  assert.equal(loads(), n + 1); assert.equal(m.told0().at(-1), 'load 2400'); assert.deepEqual(sent, [false]);
  m.end();
});

test('Play on the TV\'s remote after such a drop brings the stream back too', async () => {
  const m = await onTv('Google Cast'), origin = m.main('lan.castOrigin()'), n = m.tv.told.length;
  m.tv.emit('status', { playerState: 'PAUSED', currentTime: 2400 - origin }); await m.settle();
  m.main("recoverCast('the receiver closed the connection')"); await m.pass(5000);
  m.tv.emit('status', { playerState: 'PLAYING', currentTime: 2401 - origin }); await m.pass(3000);
  assert.deepEqual(m.tv.told.slice(n), ['load 2401']);
  m.end();
});

test('a seek made while a Google Cast film is paused leaves it paused', async () => {
  const m = await onTv('Google Cast'), origin = m.main('lan.castOrigin()'), sent = [];
  const load = m.tv.load; m.tv.load = function (h, media, cb) { sent.push([media.currentTime, !!media.paused]); return load.call(this, h, media, cb); };
  m.tv.emit('status', { playerState: 'PAUSED', currentTime: 2400 - origin }); await m.settle();
  m.run('remoteSeek(100)'); await m.pass(1000);
  assert.deepEqual(sent, [[100, true]]);
  m.end();
});

test('a subtitle file saved as UTF-16 keeps every line', (t) => {
  if (spawnSync('ffmpeg', ['-version']).error) return t.skip('no ffmpeg here');
  const { subInput } = require('../src/main/subtitle-text');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'utf16-')), text = '1\n00:00:01,000 --> 00:00:02,000\nΚαλημέρα\n\n2\n00:00:03,000 --> 00:00:04,000\nשלום\n';
  const le = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(text, 'utf16le')]), be = Buffer.from(le).swap16();
  for (const [name, data] of [['le', le], ['be', be]]) {
    const f = path.join(dir, name + '.srt'); fs.writeFileSync(f, data);
    const out = execFileSync('ffmpeg', ['-loglevel', 'error', ...subInput(f), '-c:s', 'webvtt', '-f', 'webvtt', '-']).toString('utf8');
    assert.ok(out.includes('Καλημέρα') && out.includes('שלום'), name + ': ' + out);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('every subtitle file sent to a TV is read through the same UTF-16 door', () => {
  const server = fs.readFileSync(path.join(__dirname, '../src/main/lanserver.js'), 'utf8');
  assert.ok(!server.includes('-sub_charenc'), 'lanserver.js never tells ffmpeg an encoding by itself');
  const { createReceiverSubtitles } = require('../src/main/receiver-subtitles');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsub-')), runs = [];
  const child = () => { const c = new (require('events'))(); c.stderr = new (require('events'))(); c.kill = () => {}; return c; };
  const subs = createReceiverSubtitles({ input: 'x', tracks: [{ id: 'e', idx: 0, lang: 'el', path: '/a.srt' }], dir, baseUrl: 'http://mac/', ffmpeg: 'ffmpeg',
    subInput: (f) => ['-i', 'read:' + f], spawnProcess: (_, args) => { runs.push(args); return child(); } });
  subs.prepare(subs.entries[0].url.split('/').pop(), 'tv', 1); subs.destroy();
  assert.ok(runs[0].includes('read:/a.srt'), runs[0].join(' '));
  fs.rmSync(dir, { recursive: true, force: true });
});
