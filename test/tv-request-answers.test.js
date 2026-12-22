'use strict';
// What the TV says while the Mac works on a request, when it is refused and when it fails; and Cancel (approved mockup
// tv-redesign/answers, scope 2026-12-21). The Mac's word decides when the waiting ends, not a timer on the TV.
// The whole TV page runs here (helpers/tv-page.js), driven by the remote.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tv, film, said } = require('./helpers/tv-page');

const ITEMS = ['Episode 4', 'Episode 5', 'Episode 7'].map((label, i) => ({ label, n: [4, 5, 7][i] }));
const offer = (o) => Object.assign({ type: 'lastwatched', title: 'Haunted Hotel · S02E04', positionSec: 466, durationSec: 1540, at: 9e5,
  episodes: { show: 'Haunted Hotel', season: 'Season 2', now: 0, items: ITEMS } }, o);
function ready(answers = true) {
  const t = tv();
  t.run('macAnswers = ' + answers); t.msg(offer()); t.sent.length = 0;
  return Object.assign(t, {
    req: () => t.sent[t.sent.length - 1][1].req,
    say: (a, req) => t.msg(Object.assign({ type: 'answer', request: 'carryon', req: req === undefined ? t.asked : req }, a)),
    lead: () => t.el('carry-ic').hidden ? null : t.el('carry-k').textContent, // the sign beside the top line: it is about the request
    help: () => t.el('carry-when').textContent,
    buttons: () => ['carry-resume', 'carry-start', 'carry-again', 'carry-eps', 'carry-cancel'].filter((b) => !t.el(b).hidden),
    resume() { t.run("carryOn('resume')"); t.asked = t.req(); }
  });
}
const OPENING = { state: 'working', stage: 'opening' };

test('Resume: the top line says the Mac is opening it, and the one button is Cancel', () => {
  const t = ready(); t.resume();
  assert.ok(Number.isInteger(t.asked), 'the request is numbered');
  assert.equal(t.lead(), 'Opening on your Mac…');
  assert.deepEqual([t.buttons(), t.focus()], [['carry-cancel'], 'carry-cancel']);
});

test('after 15 s it says it is still opening, for as long as the Mac says it is working', () => {
  const t = ready(); t.resume(); t.say(OPENING);
  t.tick(15100);
  assert.equal(t.lead(), 'Still opening on your Mac…');
  assert.match(t.help(), /minute or more/);
  assert.deepEqual(t.buttons(), ['carry-cancel']);
  assert.equal(t.focus(), 'carry-cancel');
  for (let i = 0; i < 12; i++) { t.tick(20000); t.say(OPENING); }
  assert.equal(t.lead(), 'Still opening on your Mac…', 'four minutes in, still waiting: the Mac is working on it');
});

test('a Mac that says nothing for a minute is reported as not answering', () => {
  const t = ready(); t.resume(); t.tick(60100);
  assert.equal(t.lead(), 'Your Mac isn’t answering');
  assert.deepEqual(t.buttons(), ['carry-again', 'carry-eps']);
});

test('a Mac that goes quiet after it answered is let go of too', () => {
  const t = ready(); t.resume(); t.say(OPENING); t.tick(131000);
  assert.equal(t.lead(), 'Your Mac isn’t answering');
});

test('a refusal shows at once, with the reason; OK on Try again asks again', () => {
  const t = ready(); t.resume(); t.say({ state: 'refused', reason: 'playing' });
  assert.equal(t.lead(), 'Your Mac is playing something else');
  assert.equal(t.help(), 'Stop it there, then try again');
  assert.deepEqual(t.buttons(), ['carry-again', 'carry-eps']);
  assert.equal(t.focus(), 'carry-again');
  const first = t.asked; t.el('carry-again').click();
  const again = t.sent[t.sent.length - 1];
  assert.equal(again[0], 'carryon'); assert.equal(again[1].from, 'resume'); assert.notEqual(again[1].req, first);
  assert.equal(t.lead(), 'Opening on your Mac…');
});

test('every reason the Mac can give has words', () => {
  const { ANSWER } = require('../src/main/receiver-protocol');
  const { words } = require('../webos-receiver/answers');
  const seen = new Set();
  for (const r of ANSWER.refused.concat(ANSWER.failed)) { const w = words(r); assert.ok(w && w.t1, r); seen.add(w.t1); }
  assert.equal(seen.size, ANSWER.refused.length + ANSWER.failed.length, 'each says something different');
});

test('an answer to an earlier request is ignored', () => {
  const t = ready(); t.resume(); const old = t.asked;
  t.say({ state: 'failed', reason: 'open' }); t.el('carry-again').click();
  t.say({ state: 'failed', reason: 'stopped' }, old);
  assert.equal(t.lead(), 'Opening on your Mac…');
});

test('the note stays when the Mac sends its offer again, and goes when a film starts', () => {
  const t = ready(); t.resume(); t.say({ state: 'failed', reason: 'download' });
  t.msg(offer());
  assert.equal(t.lead(), 'It couldn’t be downloaded');
  t.msg({ type: 'load', mediaId: 'm1', url: 'http://x/a.m3u8', title: 'x', startSec: 0 }); t.run('stop()'); t.msg(offer());
  assert.equal(t.lead(), null);
  assert.deepEqual(t.buttons(), ['carry-resume', 'carry-start', 'carry-eps']);
});

test('an offer that arrives while the Mac is working does not end the wait', () => {
  const t = ready(); t.resume(); t.say(OPENING); t.msg(offer());
  assert.equal(t.lead(), 'Opening on your Mac…');
});

test('Cancel, or Back, tells the Mac which request and brings the card back', () => {
  for (const press of [(t) => { t.tick(15100); t.el('carry-cancel').click(); }, (t) => t.press('BACK')]) {
    const t = ready(); t.resume(); t.say(OPENING); press(t);
    assert.deepEqual(JSON.parse(JSON.stringify(t.sent[t.sent.length - 1])), ['cancel', { req: t.asked }]);
    assert.equal(t.lead(), null);
    assert.deepEqual(t.buttons(), ['carry-resume', 'carry-start', 'carry-eps']);
    t.say({ state: 'failed', reason: 'stopped' });
    assert.equal(t.lead(), null, 'the Mac winding it down is not news');
  }
});

test('a picked episode: the card names it, and Try again asks for that row', () => {
  const t = ready();
  t.run('openReadyEpisodes()'); t.press('DOWN'); t.press('OK'); t.asked = t.req();
  assert.equal(t.el('carry-name').textContent, 'Episode 5');
  t.say({ state: 'failed', reason: 'download' });
  assert.equal(t.el('carry-name').textContent, 'Episode 5');
  t.el('carry-again').click();
  const a = t.sent[t.sent.length - 1][1];
  assert.deepEqual([a.from, a.play], ['episode', 1]); assert.notEqual(a.req, t.asked);
});

test('when the list changed, Try again is gone: the row it would ask for is another file now', () => {
  const t = ready();
  t.run('openReadyEpisodes()'); t.press('DOWN'); t.press('OK'); t.asked = t.req();
  t.say({ state: 'refused', reason: 'changed' });
  assert.deepEqual(t.buttons(), ['carry-eps']);
  assert.equal(t.focus(), 'carry-eps');
});

test('an older Mac: the card behaves as before', () => {
  const t = ready(false); t.run("carryOn('resume')");
  assert.deepEqual(JSON.parse(JSON.stringify(t.sent)), [['carryon', { from: 'resume' }]]);
  assert.equal(t.el('carry-resume').textContent, 'Starting…');
  assert.ok(!t.buttons().includes('carry-cancel'), 'it cannot be cancelled there');
  t.tick(60100);
  assert.match(t.lead(), /didn.t start it/);
});

// ---- during a film ----
function picking(answers = true) {
  const t = tv(); t.run('macAnswers = ' + answers); film(t);
  t.run('openEpisodes()'); t.press('OK'); // opens on the next one
  t.asked = t.sent[t.sent.length - 1][1].req;
  t.say = (a, request) => t.msg(Object.assign({ type: 'answer', request: request || 'episodes', req: t.asked }, a));
  t.card = () => said(t);
  return t;
}

test('the episode card says what is happening and stays past 15 s', () => {
  const t = picking();
  assert.deepEqual(t.card(), ['E2', 'Opening on your Mac…']);
  t.say(OPENING); t.tick(15100);
  assert.equal(t.card()[0], 'E2'); assert.match(t.card()[1], /^Still opening/);
  assert.deepEqual([t.el('note-btns').hidden, t.el('ep-cancel').hidden, t.el('wait-stop').hidden], [false, false, true]);
  assert.equal(t.focus(), 'ep-cancel');
});

test('a refused episode says so for 8 s over the film, then goes', () => {
  const t = picking(); t.say({ state: 'refused', reason: 'changed' });
  assert.deepEqual(t.card(), ['E2 didn’t start', 'The episode list has changed']);
  assert.equal(t.run('media.id'), 'm1', 'the film plays on');
  t.tick(7800); assert.ok(t.card());
  t.tick(400); assert.equal(t.card(), null);
});

test('a failed episode ends the old one, and its screen says why (decided 2026-12-22)', () => {
  const t = picking(); t.say({ state: 'failed', reason: 'download' });
  assert.equal(t.card(), null); assert.equal(t.run('media.id'), null);
  assert.equal(t.el('fail').hidden, false);
  assert.equal(t.el('fail-title').textContent, 'E2');
  assert.match(t.el('fail-code').textContent, /^It couldn’t be downloaded/);
});

test('back on the Ready screen after that, the card still says which episode did not start', () => {
  const t = picking(); t.say({ state: 'failed', reason: 'download' }); t.tick(9000);
  t.run('stop()'); t.msg(offer());
  assert.equal(t.el('carry-k').textContent, 'E2 didn’t start');
  assert.equal(t.el('carry-resume').textContent, 'Resume');
});

test('OK or Back on Cancel tells the Mac and goes to the Ready screen', () => {
  for (const k of ['OK', 'BACK']) {
    const t = picking(); t.say(OPENING); t.tick(15100); t.press(k);
    assert.ok(t.sent.some((s) => s[0] === 'cancel' && s[1].req === t.asked), k);
    assert.equal(t.run('media.id'), null, k);
    assert.equal(t.card(), null);
  }
});

test('before Cancel shows, OK still pauses and Back still asks twice', () => {
  const t = picking(); t.say(OPENING); t.press('BACK'); t.press('BACK');
  assert.ok(!t.sent.some((s) => s[0] === 'cancel'));
  assert.equal(t.run('media.id'), 'm1');
});

test('Stop while the next episode is opening: no stale note later', () => {
  const t = picking(); t.say(OPENING); t.press('STOP'); t.tick(140000);
  film(t); t.run('stop()'); t.msg(offer());
  assert.doesNotMatch(t.el('carry-k').textContent, /didn.t start/);
});

test('Play on Up next stays quiet unless it is slow or fails', () => {
  const t = tv(); t.run('macAnswers = true'); film(t);
  t.msg({ type: 'upnext', title: 'E2', left: 5, seconds: 8 }); t.press('OK');
  const ask = t.sent.filter((s) => s[0] === 'upnext').pop()[1];
  assert.equal(ask.choice, 'play'); assert.ok(Number.isInteger(ask.req));
  assert.equal(said(t), null);
  t.msg({ type: 'answer', request: 'upnext', req: ask.req, state: 'failed', reason: 'open' });
  assert.deepEqual([t.el('fail').hidden, t.el('fail-title').textContent, t.el('fail-eyebrow').textContent], [false, 'E2', 'Didn’t start']);
});

test('an audio change that fails is said on the TV for 5 s', () => {
  const t = tv(); t.run('macAnswers = true'); film(t);
  t.run("media.audioCatalog=[{id:'source-audio-0',lang:'en',selected:true},{id:'source-audio-1',lang:'fr'}]; selectMediaTrack('audio','source-audio-1')");
  t.msg({ type: 'answer', request: 'track', state: 'failed', reason: 'track' });
  assert.equal(said(t)[0], 'Couldn’t change the audio');
  assert.equal(t.run('switchingAudio'), null, 'the caption no longer says it is switching');
  t.tick(5100); assert.equal(said(t), null);
});

test('an older Mac: the episode card lets go after 15 s, as before', () => {
  const t = picking(false);
  assert.equal(t.asked, undefined);
  assert.equal(t.card()[0], 'Starting E2…');
  t.tick(15100); assert.equal(t.card(), null);
});
