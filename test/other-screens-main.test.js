'use strict';
// The main process's half of test/other-screens-opening-and-resume.test.js (2026-12-23). The whole app runs: the window
// over the preload over main.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macApp } = require('./helpers/mac-app');

const MAGNET = 'magnet:?xt=urn:btih:' + 'a'.repeat(40) + '&dn=New';

test('AirPlay taken in the macOS menu while a torrent opens: the film before does not go to the TV', async (t) => {
  const m = await macApp(); t.after(m.end); await m.open(60); await m.pass(2000);
  assert.ok(m.main('castUrl'), 'the open film can go to AirPlay');
  m.run('routeSource(' + JSON.stringify(MAGNET) + ')'); await m.settle();
  await m.airplayOn(); await m.pass(1000);
  assert.deepEqual(m.screens(), ['Mac'], 'it stays on the Mac until the torrent has opened');
  assert.equal(m.main('castEngine'), 'mpv');
});

test('a torrent asked for during a cast leaves that cast alone', async (t) => {
  const m = await macApp(); t.after(m.end); await m.open(60); await m.pass(2000);
  await m.airplayOn(); await m.airplayPlays(65); assert.deepEqual(m.screens(), ['AirPlay']);
  const before = m.main('castUrl');
  m.run('soda.torrent.selectFile(1, null)'); await m.settle();
  assert.equal(m.main('castUrl'), before); assert.deepEqual(m.screens(), ['AirPlay']);
});

test('Google Cast and DLNA start where the window says the film resumes, not where mpv still is', async (t) => {
  const m = await macApp(); t.after(m.end); await m.open(60);
  m.run("soda.cast.load('cast-1', 1200)"); await m.settle(); await m.pass(500);
  assert.deepEqual(m.tv.told, ['load 1200']);
  const d = await macApp(); t.after(d.end); await d.open(60);
  d.run("soda.dlna.load('http://dlna-1/d.xml', 1200)"); await d.settle(); await d.dlnaAnswers(); await d.pass(3000);
  assert.equal(d.main('lastAvTime'), 1200);
});

test('with no place given they start where the film is, as before', async (t) => {
  const m = await macApp(); t.after(m.end); await m.open(60);
  m.run("soda.cast.load('cast-1')"); await m.settle(); await m.pass(500);
  assert.deepEqual(m.tv.told, ['load 60']);
});

// ---- The next episode, already begun, handed on to the same TV; and the film coming back (review of 2026-12-23).
// The whole app with nothing held back: the order of events is the app's own.
const fs = require('fs'), os = require('os'), path = require('path');
const PLACE = 1200;
const TVS = {
  'Google Cast': { on: async (m) => { await m.device('Cast TV'); await m.castAnswers(); }, takes: (m) => m.castAnswers(), plays: (m, at) => m.castPlays(at), startedAt: (m) => Number(/load ([\d.]+)/.exec(m.tv.told.filter((t) => /^load/.test(t)).pop())[1]) },
  DLNA: { on: async (m) => { await m.device('Dlna TV'); await m.dlnaAnswers(); }, takes: (m) => m.dlnaAnswers(), plays: (m, at) => m.dlnaPlays(at), startedAt: (m) => m.main('lastAvTime') },
  AirPlay: { on: (m) => m.airplayOn(), takes: (m) => m.pass(3000), plays: (m, at) => m.airplayPlays(at), startedAt: (m) => m.air.at }
};
async function nextEpisode(t, tv) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'show-')), e1 = path.join(dir, 'Show.S01E01.mkv'), e2 = path.join(dir, 'Show.S01E02.mkv');
  fs.writeFileSync(e1, ''); fs.writeFileSync(e2, '');
  const m = await macApp({ file: e1 }); t.after(() => { m.end(); fs.rmSync(dir, { recursive: true, force: true }); });
  m.run('soda.history.save(' + JSON.stringify(e2) + ', ' + PLACE + ', 3000, "Show S01E02", true)'); await m.settle();
  await m.open(60); await TVS[tv].on(m); assert.notEqual(m.run('engine'), 'mpv', 'the first episode is on the TV');
  m.run('leaveCastForNext(); routeSource(' + JSON.stringify(e2) + ', false, { autoNext: true })'); await m.settle(); await m.pass(1500); await TVS[tv].takes(m);
  const saved = async () => { m.w.__saved = undefined; m.run('soda.history.get(' + JSON.stringify(e2) + ').then((v) => { __saved = v || null; })'); await m.settle(); return m.w.__saved; };
  return Object.assign(m, { e2, saved });
}
for (const tv of Object.keys(TVS)) {
  test(tv + ': the next episode, already begun, starts on the TV at its place, and the place is not written over', async (t) => {
    const m = await nextEpisode(t, tv);
    const at = TVS[tv].startedAt(m); assert.ok(at >= PLACE - 1 && at < PLACE + 10, 'the TV started at ' + at);
    await TVS[tv].plays(m, PLACE + 5); await m.pass(6000); await TVS[tv].plays(m, PLACE + 11); await m.pass(1000);
    const s = await m.saved(); assert.ok(s && s.pos >= PLACE, 'saved: ' + JSON.stringify(s));
  });
}
for (const tv of ['Google Cast', 'DLNA']) {
  test(tv + ': stopped on the Mac after the TV moved on, the film is where the TV was, not back at the old place', async (t) => {
    const m = await nextEpisode(t, tv); await TVS[tv].plays(m, 2000); await m.pass(6000); await TVS[tv].plays(m, 2006);
    await m.click(m.el('cast-stop')); await m.pass(3000);
    assert.deepEqual(m.screens().filter((s) => s !== 'Mac'), [], 'off the TV');
    assert.ok(Math.abs(m.film.at - 2006) < 15, 'the Mac is at ' + m.film.at);
  });
}
