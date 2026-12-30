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
  assert.match(failure(t), /Playback error 4/, 'and a film that fails is still the film\'s problem');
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
