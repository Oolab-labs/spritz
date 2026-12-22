'use strict';
// Measured on the LG 2026-12-22: once a film has reached its end, the TV's player takes about 8 s to let go of it, and
// nothing else opens before that. Mid-film the same takes under a second. So after *Up next* the next episode started
// about 9 s after OK or the countdown. Now the TV lets go while the card is up, and the wait is over before it matters.
// Runs the whole TV page; the fake player is emptied the way a real one is when its film is taken away.
const { test } = require('node:test');
const assert = require('node:assert');
const { tv, film } = require('./helpers/tv-page.js');

function page() {
  const t = tv(), v = t.v; t.did = [];
  film(t); v.play(); t.tick(1000); t.sent.length = 0;
  v.removeAttribute = (a) => { t.did.push('remove ' + a); };
  v.audioTracks = [{ id: '1', language: 'en', enabled: true }, { id: '2', language: 'fr', enabled: false }];
  v.load = () => { t.did.push('load'); Object.assign(v, { audioTracks: [], currentTime: 0, duration: NaN, ended: false, paused: true, readyState: 0, buffered: { length: 0 } }); };
  t.fire = (n) => (v.L[n] || []).slice().forEach((f) => f({}));
  t.end = () => { Object.assign(v, { currentTime: 3000, ended: true, paused: true }); t.fire('ended'); };
  t.card = (more) => t.msg(Object.assign({ type: 'upnext', title: 'Show.S01E02.mkv', detail: '', seconds: 10, left: 10, still: false }, more));
  t.of = (type) => t.sent.filter((m) => m[0] === type).map((m) => m[1]);
  return t;
}
const LET_GO = ['remove src', 'load'];

test('the card comes up over a finished film: the player lets go of it, once', () => {
  const t = page(); t.end();
  assert.deepEqual(t.did, [], 'not at the end itself: without a card a seek back plays it again');
  t.card();
  assert.deepEqual(t.did, LET_GO);
  t.card({ left: 9 }); t.card({ left: 8 });
  assert.deepEqual(t.did, LET_GO, 'the countdown does not repeat it');
  assert.equal(t.el('upnext').hidden, false, 'the card stays');
});

test('the same when the clock ran out to Infinity, as it does for a stream that was still growing', () => {
  const t = page(); Object.assign(t.v, { currentTime: Infinity, duration: Infinity }); t.tick(1000);
  assert.deepEqual(t.of('state').map((s) => s.state), ['ended']);
  t.card();
  assert.deepEqual(t.did, LET_GO);
});

test('a card over a film that is still playing takes nothing away', () => {
  const t = page(); t.card();
  assert.deepEqual(t.did, []);
});

test('for the Mac nothing changed: still ended, at the end, with the same tracks', () => {
  const t = page(); t.end(); t.tick(1000); t.sent.length = 0; t.card();
  t.fire('pause'); t.fire('error'); t.fire('waiting'); t.tick(3000); // an emptied player may still say things
  assert.deepEqual(t.of('state'), []); assert.deepEqual(t.of('error'), []); assert.deepEqual(t.of('tracks'), []);
  assert.equal(t.el('fail').hidden, true, 'no "Can\'t play" over the card');
  t.run('sendPosition()'); const p = t.of('position').pop();
  assert.equal(p.currentTime, 3000); assert.equal(p.durationSec, 3000);
  t.msg({ type: 'hello', sid: 's', nonce: 'n' }); // the connection dropped and came back
  const h = t.of('hello').pop().playing;
  assert.equal(h.state, 'ended'); assert.equal(h.currentTime, 3000);
});

test('the next film opens and is heard as usual', () => {
  const t = page(); t.end(); t.card(); t.sent.length = 0;
  t.msg({ type: 'load', mediaId: 'm2', url: 'http://x/b.m3u8', title: 'Show.S01E02.mkv', startSec: 0 });
  Object.assign(t.v, { duration: 2000, currentTime: 0, readyState: 4 }); t.fire('loadedmetadata'); t.fire('playing'); t.v.currentTime = 5; t.tick(1000);
  assert.equal(t.v.src, 'http://x/b.m3u8');
  assert.deepEqual(t.of('state').map((s) => s.state), ['loading', 'playing']);
  assert.equal(t.of('loaded')[0].durationSec, 2000);
  assert.equal(t.of('position').pop().currentTime, 5);
});

test('the card goes without a next film (the Mac went quiet): the film still says it is finished, at its end', () => {
  const t = page(); t.end(); t.card(); t.tick(5000);
  assert.equal(t.el('upnext').hidden, true);
  t.run('paint()');
  assert.equal(t.el('state-label').textContent, 'Finished');
  assert.equal(t.el('pos').style.transform, 'translateX(0%)', 'the bar stays full');
});

test('and playing it again still works: it is opened again where the viewer asked', () => {
  for (const [how, want] of [["seekBy(-30)", 2970], ['seekTo(100)', 100], ['requestPlayback(true)', 0]]) {
    const t = page(); t.run("media.loadMsg.autoplay=false; media.subtitleTrackId='s2'; media.subDelay=0.5"); // opened paused; both chosen since
    t.end(); t.card(); t.tick(5000); t.sent.length = 0; t.v.src = '';
    t.run('requestPlayback(false)'); assert.equal(t.v.src, '', 'Pause on a finished film opens nothing');
    t.run(how);
    assert.equal(t.v.src, 'http://x/a.m3u8', how);
    Object.assign(t.v, { duration: 3000, readyState: 4 }); t.fire('loadedmetadata');
    assert.equal(t.v.currentTime, want, how); assert.equal(t.v.paused, false, how);
    assert.equal(t.run('filmEnded()'), false, how);
    assert.equal(t.run('media.subtitleTrackId'), 's2', how); assert.equal(t.run('media.subDelay'), 0.5, how);
  }
});

// After Play now the finished film is behind the wait for the next one. OK and the Play keys leave it alone then
// (tv-ok-after-play-now.test.js); so must everything else that can open it.
const PRESSES = {
  'Left': (t) => t.press('LEFT'), 'Right': (t) => t.press('RIGHT'), 'Rewind': (t) => t.press('RW'), 'Fast forward': (t) => t.press('FF'),
  'the pointer on back 30': (t) => t.el('seek-back').click(), 'the pointer on play': (t) => t.el('play-pause').click(),
  'the pointer on the bar': (t) => t.el('track').L.click.forEach((f) => f({ clientX: 500 })),
  'a seek from the Mac': (t) => t.msg({ type: 'seek', toSec: 100 })
};
for (const [what, press] of Object.entries(PRESSES)) {
  test('while the next film is on its way, ' + what + ' does not open the finished one again', () => {
    const t = page(); t.end(); t.card(); t.press('OK'); t.tick(1000); t.v.src = ''; t.sent.length = 0;
    press(t); t.tick(3000);
    assert.equal(t.v.src, ''); assert.deepEqual(t.of('state'), []);
    if (!/pointer/.test(what)) assert.doesNotMatch(String(t.el('ui').className), /show/, 'nor do its controls come up over the wait'); // moving the pointer has shown them already
    t.tick(61000); press(t); t.tick(3000);
    assert.equal(t.v.src, 'http://x/a.m3u8', 'nothing came for a minute: it plays again');
  });
}
