'use strict';

// The Mac falls silent mid-film (asleep, off the Wi-Fi), the film on the TV runs out of what it had fetched, and the
// TV's player gives up. The TV used to show its failure screen ("Spritz stopped … Play it again from Spritz") and forget
// the film, so when the Mac came back a moment later nothing told the person the film would carry on, and Back on that
// screen was not remembered as a Stop: the Mac sent the film again to a TV the person had sent home.
//
// Now the TV knows the difference between a Mac that closed the line (Spritz was quit: the old words stay) and one that
// fell silent (#351). For the silent one it shows the approved card instead of a failure: "<Mac> isn't answering / Wake it
// and check that Spritz is open. The film carries on when it's back.", with Keep waiting and Stop. The film coming back
// takes the card away. Stop is remembered as a Stop. If the Mac is back and sends no film, the old screen is shown.
//
// The whole TV page as written, with its clock (helpers/tv-page.js).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tv, film, said } = require('./helpers/tv-page');

const shown = (t, id) => !t.el(id).hidden;
// The player gives up, as the LG's does when the film runs dry (MEDIA_ELEMENT_ERROR 4).
const playerFails = (t) => { t.v.error = { code: 4, message: 'MEDIA_ELEMENT_ERROR: Format error' }; (t.v.L.error || []).slice().forEach((f) => f({})); };
// A film plays, the Mac says `alive` and then nothing for 16 s, and the film runs dry.
function waiting() {
  const t = tv(); film(t);
  t.msg({ type: 'alive' }); t.tick(16000);
  assert.equal(t.run('macLinked'), false);
  playerFails(t);
  return t;
}
const CARD = ['Your Mac isn\u2019t answering', 'Wake it and check that Spritz is open. The film carries on when it\u2019s back.'];

test('the film runs dry while the Mac is silent: the card, not a failure, and the TV no longer claims the film', () => {
  const t = waiting();
  assert.equal(shown(t, 'fail'), false, 'no "Spritz stopped", no "Can\'t play"');
  assert.deepEqual(said(t), CARD);
  assert.deepEqual([shown(t, 'wait-keep'), shown(t, 'wait-stop'), t.focus()], [true, true, 'wait-keep'], 'it asks, and Keep waiting has the remote');
  assert.equal(t.run('media.id'), null, 'the player has let go: the TV does not say it is playing');
});

test('Stop on the card goes home, and is remembered as a Stop', () => {
  const t = waiting();
  t.el('wait-stop').click();
  assert.deepEqual([said(t), t.el('home').style.display], [null, 'flex']);
  assert.equal(t.run('lastStop().mediaId'), 'm1', 'the Mac is told when it is back, and does not send the film again');
});

test('Keep waiting takes the buttons away for a minute; Back does the same, and brings them back', () => {
  const t = waiting();
  t.el('wait-keep').click();
  assert.deepEqual([said(t), shown(t, 'note-btns')], [CARD, false], 'the card stays, without its question');
  t.press('BACK');
  assert.equal(shown(t, 'note-btns'), true, 'Back asks again, so Stop is always two presses away at most');
  t.press('BACK');
  assert.deepEqual([said(t), shown(t, 'note-btns'), shown(t, 'fail')], [CARD, false, false], 'Back on the question is Keep waiting');
  t.tick(61000);
  assert.equal(shown(t, 'note-btns'), true, 'a minute later it asks again');
});

test('the film coming back takes the card away', () => {
  const t = waiting();
  t.run('authed = true; setConn(true)'); // the Mac is back and has proved itself
  t.msg({ type: 'load', mediaId: 'm2', url: 'http://x/a.m3u8', title: 'Show.S01E01.mkv', startSec: 20 });
  assert.equal(said(t), null);
  assert.equal(t.run('media.id'), 'm2');
  t.tick(30000);
  assert.equal(shown(t, 'fail'), false, 'and no failure follows');
});

test('the Mac is back but sends no film: the old screen, after ten seconds', () => {
  const t = waiting();
  t.run('authed = true; setConn(true)');
  t.tick(9000);
  assert.deepEqual([said(t), shown(t, 'fail')], [CARD, false], 'it may still be on its way');
  t.tick(2000);
  assert.equal(shown(t, 'fail'), true);
  assert.match(t.el('fail-code').textContent, /Play it again from Spritz/);
});

test('a Mac that closed the line (Spritz was quit) still gets the words it had', () => {
  const t = tv(); film(t);
  t.run("setConn(false, 'Reconnecting\\u2026')"); // the socket closed: nothing fell silent
  playerFails(t);
  assert.equal(shown(t, 'fail'), true);
  assert.match(t.el('fail-code').textContent, /Spritz on your Mac stopped\. Play it again from Spritz\./);
});
