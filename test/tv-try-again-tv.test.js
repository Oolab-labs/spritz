'use strict';

// "Try again" on the TV's "Can't play" screen, the TV's half (step 4 of the TV app plan, second half, part B; approved
// mockups polish-round `cantplay-format`, `cantplay-stopped`).
//
//   The screen opens on Try again, with Back beside it, when the Mac says it knows the word (`again`). An older Mac
//   gets the screen as it was: Back alone, and words that name no button.
//   Try again asks the Mac once (a held OK is one request) and says "Starting…". The film arriving ends it. A Mac that
//   refuses, fails or says nothing gets words the TV already has, and the button back.
//   Back while it waits takes the request back first.
//   "Spritz stopped" and "Didn't start" have no Try again: there the Mac is gone, or has just said no.
//
// The whole TV page, run as written; the test is the Mac, the player and the remote.

const { test } = require('node:test'), assert = require('node:assert/strict');
const { tv, film } = require('./helpers/tv-page');
const Answers = require('../webos-receiver/answers.js');

const said = (t) => [t.el('fail-eyebrow').textContent, t.el('fail-code').textContent];
const asks = (t) => t.sent.filter(([type]) => type === 'carryon' || type === 'cancel').map(([type, f]) => [type, f.from, f.req]);
// A film that broke part of the way in (70 s of picture from 25:00), on a Mac that knows `again` or does not.
function failed({ again = true, sec = 70 } = {}) {
  const t = tv(); t.run('macAnswers = true; macAgain = ' + again); film(t);
  const at = (x) => { t.v.currentTime = x; t.v.L.timeupdate.forEach((f) => f({})); };
  at(0); at(1500); for (let i = 1; i <= sec; i++) at(1500 + i);
  t.v.error = { code: 3, message: '' }; t.v.L.error.forEach((f) => f({}));
  t.sent.length = 0;
  return t;
}
const answer = (t, state, reason) => t.msg({ type: 'answer', request: 'carryon', state, reason, req: asks(t)[0][2] });

test('a Mac that knows the word: the screen opens on Try again, and its words name it', () => {
  const t = failed();
  assert.deepEqual([t.el('fail-again').hidden, t.el('fail-again').textContent, t.focus()], [false, 'Try again', 'fail-again']);
  assert.deepEqual(said(t), ['The film stopped', 'Something went wrong part of the way in.\nTry again to carry on from 26:10.']);
  const early = failed({ sec: 3 });
  assert.deepEqual([early.el('fail-again').hidden, early.focus(), said(early)[0]], [false, 'fail-again', 'This TV can’t play it']);
});

test('an older Mac: Back alone, and words that name no button', () => {
  const t = failed({ again: false });
  assert.deepEqual([t.el('fail-again').hidden, t.focus()], [true, 'fail-back']);
  assert.equal(said(t)[1], 'Something went wrong part of the way in.\nGo back to carry on from 26:10.');
  t.press('OK');
  assert.deepEqual(asks(t), [], 'nothing it would not understand is sent');
});

test('the page reads the word in both messages where the Mac says what it can do', () => {
  // (Those two handlers need a real proof to reach, so this one reads the page: the same line in both, beside `answers`.)
  const html = require('fs').readFileSync(require('path').join(__dirname, '../webos-receiver/index.html'), 'utf8');
  assert.equal((html.match(/authed = true; macAnswers = m\.answers === true; macAgain = m\.again === true;/g) || []).length, 2);
  assert.equal((html.match(/macAnswers = m\.answers === true/g) || []).length, 2, 'and nowhere without it');
  const t = tv(); assert.equal(t.run('macAgain'), false, 'until a Mac says so, there is no Try again');
});

test('Try again asks once, for "again" and no id, and says it is starting', () => {
  const t = failed();
  t.press('OK'); t.press('OK'); t.el('fail-again').click();
  assert.deepEqual(asks(t).map((a) => a.slice(0, 2)), [['carryon', 'again']]);
  assert.equal(typeof asks(t)[0][2], 'number', 'with a number, so the Mac can answer it');
  assert.equal('id' in t.sent.find(([type]) => type === 'carryon')[1], false);
  assert.equal(t.el('fail-again').textContent, 'Starting…');
  assert.equal(t.el('fail').hidden, false, 'the screen stays until the film comes');
});

test('nothing moves when it is pressed: the button is as wide as its longer words from the start', () => {
  const html = require('fs').readFileSync(require('path').join(__dirname, '../webos-receiver/index.html'), 'utf8');
  assert.match(html, /\n  #fail-again \{ min-width: 216px; \}/, '"Starting…" measures 215 px in the button\'s type; "Try again" 201');
});

test('the film arriving ends it', () => {
  const t = failed(); t.press('OK');
  film(t);
  assert.equal(t.el('fail').hidden, true);
  t.tick(Answers.QUIET_MS + 1000);
  assert.equal(t.el('fail').hidden, true, 'and no late "the Mac said nothing"');
  assert.equal(t.el('fail-again').textContent, 'Try again', 'the button is itself again for the next time');
});

test('a Mac that says no, or fails: its reason in words the TV has, and the button back', () => {
  for (const [state, reason] of [['refused', 'playing'], ['failed', 'open'], ['refused', 'gone']]) {
    const t = failed(); t.press('OK'); answer(t, state, reason);
    const w = Answers.words(reason);
    assert.deepEqual(said(t), ['Didn’t start', w.t1 + '.' + (w.t2 ? ' ' + w.t2 + '.' : '')], reason);
    assert.deepEqual([t.el('fail-again').textContent, t.el('fail-again').hidden, t.focus()], ['Try again', false, 'fail-again'], reason);
    t.press('OK');
    assert.equal(asks(t).filter((a) => a[0] === 'carryon').length, 1, 'OK still held from the first press asks nothing more');
    t.tick(600); t.press('OK');
    assert.equal(asks(t).filter((a) => a[0] === 'carryon').length, 2, 'a new press asks again');
  }
});

test('a Mac that says nothing for a minute is given up on; one that says it is working is waited for', () => {
  const quiet = failed(); quiet.press('OK'); quiet.tick(Answers.QUIET_MS + 100);
  assert.equal(said(quiet)[0], 'Didn’t start');
  assert.equal(quiet.el('fail-again').textContent, 'Try again');
  const busy = failed(); busy.press('OK'); answer(busy, 'working');
  busy.tick(Answers.QUIET_MS + 100);
  assert.equal(busy.el('fail-again').textContent, 'Starting…', 'still waiting: the Mac said it is at it');
  busy.tick(Answers.WORKING_MS);
  assert.equal(busy.el('fail-again').textContent, 'Try again', 'until it too goes quiet');
});

test('Back while it waits takes the request back, then goes home', () => {
  const t = failed(); t.press('OK'); const req = asks(t)[0][2];
  t.press('BACK');
  assert.deepEqual(asks(t).slice(1), [['cancel', undefined, req]]);
  assert.equal(t.el('fail').hidden, true);
  const plain = failed(); plain.press('BACK');
  assert.deepEqual(asks(plain), [], 'nothing to take back when nothing was asked');
});

test('Left and Right move between the two buttons; OK on Back goes home', () => {
  const t = failed();
  t.press('RIGHT'); assert.equal(t.focus(), 'fail-back');
  t.press('RIGHT'); assert.equal(t.focus(), 'fail-back', 'it stops at the end');
  t.press('LEFT'); assert.equal(t.focus(), 'fail-again');
  t.press('RIGHT'); t.press('OK');
  assert.deepEqual([asks(t), t.el('fail').hidden], [[], true]);
});

test('"Spritz stopped" and "Didn’t start" have no Try again', () => {
  const gone = tv(); gone.run('macAnswers = true; macAgain = true'); film(gone); gone.run('macLinked = false');
  gone.v.error = { code: 4, message: '' }; gone.v.L.error.forEach((f) => f({}));
  assert.deepEqual([said(gone)[0], gone.el('fail-again').hidden, gone.focus()], ['Spritz stopped', true, 'fail-back']);
  const no = failed(); no.run("showFailure('E2', 'Your Mac couldn’t send it to this TV. Try again.', { eyebrow: 'Didn’t start' })");
  assert.deepEqual([no.el('fail-again').hidden, no.focus()], [true, 'fail-back']);
});
