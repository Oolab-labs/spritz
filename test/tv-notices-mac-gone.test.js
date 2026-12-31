'use strict';

// Neither app checked that the other was still there: each trusted an open socket.
//
// A Mac that goes to sleep, or drops off the Wi-Fi, says no goodbye, so the TV's socket stays "open" for minutes. The TV
// went on showing "Connected"; the film ran out of what it had fetched (about 25 s on the LG), and then the TV said
// "Can't play / Playback error 4 / Format error": the words for a bad film, for a film that was fine. Measured on the LG
// on 2026-12-23 by stopping the Spritz process mid-film, and left "not fixed".
//
// The Mac did ping the TV all along, but as WebSocket pings, which a web page never sees. Now the Mac also says `alive`
// every 5 s, in the page's own language, and a TV that has heard one takes 15 s of silence for what it is: the line is
// given up, the TV says it is reconnecting, and if the film then fails the TV says the Mac has gone, not that the film
// is bad. A Spritz from before this sends no `alive`, and its silence is judged as before.
//
// The whole TV page as written (helpers/tv-page.js), and the real receiver service on a real socket (helpers/receiver-mac.js).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tv, film } = require('./helpers/tv-page');
const { withMac, until } = require('./helpers/receiver-mac');

const FORMAT_ERROR = "showPlaybackError('Show.S01E01.mkv', { code: 4, message: 'MEDIA_ELEMENT_ERROR: Format error' })";
const failure = (t) => t.el('fail-eyebrow').textContent + ' / ' + t.el('fail-code').textContent;

test('a Mac that falls silent mid-film is taken for gone after 15 s, and the film\'s failure is then told as the Mac\'s', () => {
  const t = tv(); film(t);
  for (let i = 0; i < 3; i++) { t.msg({ type: 'alive' }); t.tick(5000); }
  assert.equal(t.run('macLinked'), true, 'heard every 5 s: still there');
  t.tick(9000);
  assert.equal(t.run('macLinked'), true, '14 s of silence is not yet enough');
  t.tick(2000);
  assert.equal(t.run('macLinked'), false, 'after 15 s without a word the line is given up');
  t.run(FORMAT_ERROR); // the film runs dry and the TV's player reports it this way (measured on the LG)
  assert.doesNotMatch(failure(t), /Playback error|Format error|Can.t play/i, 'the film is fine: the Mac has gone');
});

test('anything the Mac says counts as hearing from it', () => {
  const t = tv(); film(t);
  t.msg({ type: 'alive' });
  for (let i = 0; i < 20; i++) { t.tick(2000); t.msg({ type: 'download', mediaId: 'm1', rate: 500000, sources: 3 }); }
  assert.equal(t.run('macLinked'), true, '40 s with no `alive` but a report every 2 s');
});

test('a Spritz that never says `alive` is not judged by its silence', () => {
  const t = tv(); film(t);
  t.tick(120000);
  assert.equal(t.run('macLinked'), true, 'an older Spritz on the Mac: as before');
  t.run(FORMAT_ERROR);
  assert.match(failure(t), /This TV can’t play it/, 'and a film that fails is still the film\'s problem');
});

test('`alive` from something that has not proved itself to be the Mac arms nothing', () => {
  const t = tv(); film(t);
  t.run('authed = false'); t.msg({ type: 'alive' }); t.run('authed = true');
  t.tick(60000);
  assert.equal(t.run('macLinked'), true);
});

test('the Mac says `alive` to a TV that has proved itself, again and again', async () => {
  await withMac(async ({ connect }) => {
    const c = await connect(null);
    await until('three of them', () => c.msgs.filter((m) => m.type === 'alive').length >= 3);
    const first = c.msgs.findIndex((m) => m.type === 'alive'), signedIn = c.msgs.findIndex((m) => m.type === 'auth.ok');
    assert.ok(signedIn >= 0 && first > signedIn, 'not before the TV has proved itself');
  }, { aliveMs: 30 });
});

// A TV that gives up on a silent Mac closes its line, and the Mac took any clean close for "the TV app was quit": it
// let go of the film, took the stream away and said "The TV stopped". So a Mac that was only out of reach for 20 s came
// back to a TV still playing, with nobody in control, and a Mac that slept came back to a TV it no longer sent the film
// to. Found the day #351 went in, by reading and by short runs with these helpers.
//
// The TV now says why it hangs up (close code 4001), and the Mac takes that for an outage: it keeps the film for that
// TV, as it does when a line simply drops, and what the TV says when it is back decides the rest.
const FILM = { mediaId: 'm1', epoch: 'e1' };

test('the TV hangs up on a silent Mac with a reason', () => {
  const t = tv(); film(t);
  t.run('__closed = null; ws = { readyState: 1, close: function (code, reason) { __closed = [code, reason]; }, send: function () {} }');
  t.msg({ type: 'alive' });
  t.tick(16000);
  assert.equal(t.run('JSON.stringify(__closed)'), '[4001,"mac-silent"]');
});

test('a line the TV gives up for any other reason is closed without one, as before', () => {
  const t = tv(); film(t);
  t.run('__closed = null; ws = { readyState: 1, close: function (code, reason) { __closed = [code, reason]; }, send: function () {} }');
  t.run('retry()');
  assert.equal(t.run('JSON.stringify(__closed)'), '[null,null]', 'no code, no reason');
});

test('the Mac takes that hang-up for an outage: the film is still that TV\'s, and is sent again when it is back without it', async () => {
  await withMac(async ({ svc, stopped, connect }) => {
    const c = await connect(null);
    svc.play('lg-1', { ...FILM, url: 'http://mac/a.m3u8' });
    await until('the load', () => c.msgs.some((m) => m.type === 'load'));
    c.report('loaded', { ...FILM, durationSec: 5000 }); c.report('state', { ...FILM, state: 'playing' });
    await until('playing', () => svc.targets()[0].playback && svc.targets()[0].playback.state === 'playing');
    c.hangUp(4001);
    await until('the Mac sees the line go', () => svc.targets()[0].status === 'offline');
    assert.deepEqual(stopped, [], 'not "the TV app was quit": nothing is taken back');
    const back = await connect(null); // the TV is back, and its film has run dry meanwhile
    await until('the film again', () => back.msgs.some((m) => m.type === 'load'));
    assert.deepEqual(stopped, []);
  });
});

test('a TV app that is really quit still ends the film on the Mac', async () => {
  await withMac(async ({ svc, stopped, connect }) => {
    const c = await connect(null);
    svc.play('lg-1', { ...FILM, url: 'http://mac/a.m3u8' });
    await until('the load', () => c.msgs.some((m) => m.type === 'load'));
    c.report('loaded', { ...FILM, durationSec: 5000 }); c.report('state', { ...FILM, state: 'playing' });
    await until('playing', () => svc.targets()[0].playback && svc.targets()[0].playback.state === 'playing');
    c.hangUp(); // no reason: the page was closed
    await until('the film taken back', () => stopped.length === 1);
    assert.equal(stopped[0].closed, true);
  });
});
