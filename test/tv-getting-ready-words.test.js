'use strict';

// A film sent from the Mac to a Spritz TV: what the Mac says while it is on its way.
//
// After the TV's row was picked the Mac said nothing at all while it prepared the film (0.6 to 7.7 s in real use), then
// said "Playing on <TV>" the moment the film was SENT, before the TV had played anything, and nothing watched for a
// start that never came. The other routes show a spinner, or "Getting the TV ready…".
//
// Now: "Getting <TV> ready…" while the film is prepared (and no spinner: the film plays on here until the TV has it);
// "Starting on <TV>…" once it is sent; and "Playing on <TV>" only when the TV says it has the film.
//
// The whole app runs (helpers/mac-app.js). The test is mpv, the TV and the viewer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macApp } = require('./helpers/mac-app');

const up = (m, id) => !m.el(id).classList.contains('hidden');
const says = (m) => ({
  overlay: up(m, 'casting-overlay') ? m.el('casting-overlay').querySelector('.cast-text').textContent : null,
  message: m.el('toast').textContent || null, spinner: up(m, 'spinner'),
  breathing: m.el('casting-overlay').classList.contains('connecting'), on: m.run('engine'),
});

test('the Mac says what is happening from the pick until the TV plays', async (t) => {
  const m = await macApp(); t.after(m.end); await m.open(60);

  await m.spritz('Den'); // picked: the film is being prepared for it
  assert.deepEqual(says(m), { overlay: null, message: 'Getting Den ready…', spinner: false, breathing: says(m).breathing, on: 'mpv' },
    'while the film is prepared: the reason, and the film is still the Mac\'s and plays on');

  await m.ready(); // the film has been sent to the TV
  let s = says(m);
  assert.equal(s.overlay, 'Starting on Den…', 'sent is not playing');
  assert.deepEqual([s.message, s.spinner, s.breathing, s.on], [null, false, true, 'receiver'], 'the wait is now the TV\'s: its badge breathes');

  await m.plays('den', 60); // the TV says it has the film
  s = says(m);
  assert.deepEqual([s.overlay, s.breathing], ['Playing on Den', false]);
});

test('a film that cannot be sent takes the words away again', async (t) => {
  const m = await macApp(); t.after(m.end); await m.open(60);
  m.refuse('den'); // this TV takes no film
  await m.spritz('Den');
  assert.equal(says(m).message, 'Getting Den ready…');
  await m.ready();
  const s = says(m);
  assert.deepEqual([s.overlay, s.spinner, s.on], [null, false, 'mpv']);
  assert.doesNotMatch(s.message || '', /Getting Den ready/);
});

test('another screen picked while the TV is still getting ready takes the words away', async (t) => {
  const m = await macApp(); t.after(m.end); await m.open(60);
  await m.spritz('Den');
  assert.equal(says(m).message, 'Getting Den ready…');
  await m.device('Cast TV');
  assert.doesNotMatch(says(m).message || '', /Getting Den ready/, 'nobody waits for that TV now');
});

// A TV that dropped off the network mid-film changed nothing in the window except a seek bar that stopped working: it
// went on saying "Playing on <TV>" for the two minutes the Mac waits for it. Now it says the TV isn't answering, and
// "Playing on" comes back when the TV does.
test('a TV that drops off the network is said to be out of touch, until it is back', async (t) => {
  const m = await macApp(); t.after(m.end); await m.open(60);
  await m.spritz('Den'); await m.ready(); await m.plays('den', 60);
  assert.equal(says(m).overlay, 'Playing on Den');

  await m.drops('den');
  let s = says(m);
  assert.deepEqual([s.overlay, s.breathing, s.on], ['Den isn\u2019t answering \u00b7 waiting', true, 'receiver'], 'the film may still be playing there: the Mac waits, and says so');

  await m.returns('den'); await m.plays('den', 75);
  s = says(m);
  assert.deepEqual([s.overlay, s.breathing], ['Playing on Den', false]);
});

test('a TV that drops off before it has played anything goes back to "Starting on" when it returns', async (t) => {
  const m = await macApp(); t.after(m.end); await m.open(60);
  await m.spritz('Den'); await m.ready();
  await m.drops('den');
  assert.equal(says(m).overlay, 'Den isn\u2019t answering \u00b7 waiting');
  await m.returns('den');
  assert.equal(says(m).overlay, 'Starting on Den\u2026');
});
