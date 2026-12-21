'use strict';
// Resume on the TV while the Mac is still opening that same film (manual test 2026-12-21, 23:40). The Mac compared
// names only, took the film as one it held, and cast an address that answered 404. After a Stop on the Mac it did the
// same with nothing open at all. Now it waits for an opening film, and reopens one that is not open.
// Runs the renderer's own functions together (helpers/renderer-mac.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mac, settle, FILM } = require('./helpers/renderer-mac');

test('Resume while the film is opening waits, then starts on the TV at the saved place', async () => {
  const m = mac({ pos: 466, dur: 1540 });
  m.vars.routeSource(FILM); // the viewer opened it on the Mac
  m.tv(true); await settle();
  assert.deepEqual(m.plays, [], 'nothing is sent before the film is open');
  assert.equal(m.loads.length, 1, 'and it is not opened a second time');
  m.loaded(); await settle();
  assert.deepEqual(m.plays, [{ id: 'lg', start: 466, loaded: true }]);
});

test('Start over while the film is opening starts on the TV at 0:00', async () => {
  const m = mac({ pos: 466, dur: 1540 });
  m.vars.routeSource(FILM);
  m.tv(false); await settle();
  m.loaded(); await settle();
  assert.deepEqual(m.plays, [{ id: 'lg', start: 0, loaded: true }]);
});

test('Resume between the film loading and its saved place being read is not lost', async () => {
  const m = mac({ pos: 466, dur: 1540 });
  m.vars.routeSource(FILM);
  m.hold(); m.loaded(); await settle();
  m.vars.st.paused = true; // paused by hand: a playing Mac is busy
  m.tv(true); m.release(); await settle();
  assert.deepEqual(m.plays, [{ id: 'lg', start: 466, loaded: true }]);
});

test('Resume after the film was stopped on the Mac opens it again', async () => {
  const m = mac({ pos: 466, dur: 1540 });
  m.vars.routeSource(FILM); m.loaded(); await settle();
  m.vars.stop();
  m.tv(true); await settle();
  assert.deepEqual(m.plays, [], 'nothing is open to send');
  assert.equal(m.loads.length, 2, 'the film is opened again');
  m.loaded(); await settle();
  assert.deepEqual(m.plays, [{ id: 'lg', start: 466, loaded: true }]);
});

test('Resume after the Mac stopped an open that never finished opens it again', async () => {
  const m = mac({ pos: 466, dur: 1540 });
  m.vars.routeSource(FILM); m.vars.stop();
  m.tv(true); await settle();
  assert.equal(m.loads.length, 2);
});

test('Resume after the film failed to open opens it again', async () => {
  const m = mac({ pos: 466, dur: 1540 });
  m.vars.routeSource(FILM); m.vars.dispatch({ type: 'end-file', reason: 4 });
  m.tv(true); await settle();
  assert.deepEqual(m.plays, []);
  assert.equal(m.loads.length, 2);
});

test('an open film goes straight back to the TV, as before', async () => {
  const m = mac(null);
  m.vars.routeSource(FILM); m.loaded(); await settle();
  Object.assign(m.vars.st, { paused: true, currentTime: 900 });
  m.tv(true); await settle();
  assert.deepEqual(m.plays, [{ id: 'lg', start: 900, loaded: true }]);
  assert.equal(m.loads.length, 1);
});
