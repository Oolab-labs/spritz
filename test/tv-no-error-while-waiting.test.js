'use strict';
// The viewer picked an episode and the old one's stream died before the new one came: the TV said "Can't play … This TV
// stopped with an error" over a request that was going fine (logs 2026-12-21/22, scope X5). While the Mac is working on
// the request, the card stays up on black. If the request then fails, the screen says which episode and why.
// The whole TV page runs here (helpers/tv-page.js), driven by the remote and by what the Mac says.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tv, film, said } = require('./helpers/tv-page');
const A = require('../webos-receiver/answers');

// A film, and the next episode (E2) picked from the list. `answers`: whether this Mac says how a request is going.
function page({ answers = true, linked = true } = {}) {
  const t = tv(); t.run('macAnswers = ' + answers); film(t, 'e4');
  if (!linked) t.run('setConn(false)');
  const last = (type) => t.sent.filter((m) => m[0] === type).pop();
  return Object.assign(t, { last,
    pick() { t.run('openEpisodes()'); t.press('OK'); t.req = last('episodes')[1].req; if (answers) t.answer('working'); },
    answer: (state, reason) => t.msg({ type: 'answer', request: 'episodes', req: t.req, state, reason }),
    die() { t.v.error = { code: 4, message: 'Format error' }; t.v.L.error.forEach((f) => f({})); },
    film: () => t.run('media.id'), failed: () => !t.el('fail').hidden, cancelled: () => !!last('cancel') });
}

test('the old stream dies while the next episode is coming: the message stays, no "Can\'t play"', () => {
  const p = page(); p.pick(); assert.equal(said(p)[0], 'E2');
  p.die();
  assert.equal(p.failed(), false, '"Can\'t play" over a request that is going fine');
  assert.equal(said(p)[0], 'E2');
  assert.equal(p.el('stage').style.display, 'block', 'on black, not the Ready screen');
  assert.equal(p.film(), null, 'and the TV does not claim to hold the old film');
  assert.ok(p.sent.some((m) => m[0] === 'error' && m[1].mediaId === 'e4' && m[1].fatal), 'the Mac still hears of it');
});

test('no request, an older Mac, or a Mac that has gone: the error shows as before', () => {
  const a = page(); a.die(); assert.equal(a.failed(), true);
  const b = page({ answers: false }); b.pick(); b.die(); assert.equal(b.failed(), true, 'its message has only a timer: nothing would replace the black');
  const c = page(); c.pick(); c.run('setConn(false)'); c.die(); assert.equal(c.failed(), true);
});

for (const dead of [true, false]) {
  test('the episode does not start (' + (dead ? 'old stream already gone' : 'old one still playing') + '): the old one stops and the TV says why', () => {
    const p = page(); p.pick(); if (dead) p.die();
    p.answer('failed', 'prepare');
    assert.equal(p.failed(), true);
    assert.equal(p.el('fail-title').textContent, 'E2', 'the episode picked, not the one left');
    assert.equal(p.el('fail-eyebrow').textContent, 'Didn\u2019t start');
    assert.equal(p.el('fail-code').textContent, 'Your Mac couldn\u2019t send it to this TV. Try again.');
    assert.equal(p.el('fail-lede').hidden, true, 'not "This TV stopped with an error"');
    assert.equal(said(p), null, 'said once');
    assert.equal(p.el('stage').style.display, 'block'); assert.equal(p.el('home').style.display, 'none');
    assert.equal(p.film(), null); assert.equal(p.last('state')[1].state, 'idle');
    p.press('BACK'); assert.equal(p.failed(), false); assert.equal(p.el('home').style.display, 'flex');
  });
}

test('a Mac that goes quiet during the gap: the screen says so instead of staying black', () => {
  const p = page(); p.pick(); p.die(); p.tick(A.WORKING_MS + 1000);
  assert.equal(p.failed(), true); assert.equal(p.el('fail-code').textContent, 'Your Mac isn\u2019t answering. Check that Spritz is open.');
});

test('refused while the film plays: the film plays on, the message says why', () => {
  const p = page(); p.pick(); p.answer('refused', 'changed');
  assert.equal(p.failed(), false); assert.equal(p.film(), 'e4'); assert.deepEqual(said(p), ['E2 didn\u2019t start', 'The episode list has changed']);
});

test('the remote during the gap: Back cancels, OK cancels once Cancel is up, nothing else leaves', () => {
  const p = page(); p.pick(); p.die();
  p.press('OK'); p.press('LEFT'); assert.equal(p.cancelled(), false);
  p.press('BACK');
  assert.equal(p.last('cancel')[1].req, p.req); assert.equal(p.el('home').style.display, 'flex');
  const q = page(); q.pick(); q.die(); q.tick(A.SLOW_MS + 100);
  assert.deepEqual([q.el('note-btns').hidden, q.el('ep-cancel').hidden, q.focus()], [false, false, 'ep-cancel']);
  q.press('OK'); assert.equal(q.cancelled(), true);
});

test('the next film arrives: the gap is over, and a later error is that film\'s own', () => {
  const p = page(); p.pick(); p.die(); film(p, 'e5'); assert.equal(said(p), null);
  p.die(); assert.equal(p.failed(), true);
});
