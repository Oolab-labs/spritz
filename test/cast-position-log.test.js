'use strict';

// Which position does Continue Watching save during a Chromecast cast, and why?
//
// On 2026-12-16 two episodes watched over Chromecast kept saving to the end, but saved the wrong place:
// E03 at 7:46 of 25:21 and E04 at 13:05 of 25:58. Both fit the TV's own stream clock saved without the
// film time it started from (1521 − 1055 and 1558 − 773, with re-casts at about 17:35 and 12:53). The
// LG dropped the Cast connection repeatedly in those episodes; a check on 2026-12-18 without drops
// saved correctly. The debug log never recorded a save, so the leak can't be found from a log yet.
//
// cast-position-log keeps the last reading of the TV's clock, the offset added to it, and whether a
// stream was live, and turns each saved position into one log line that says whether it matches film
// time or the raw clock. It also flags status frames that arrive with no live stream, which is where
// the offset is not added.

const { test } = require('node:test');
const assert = require('assert');
const { createPositionLog } = require('../src/main/cast-position-log');

test('a save that matches film time is logged plainly', () => {
  const log = createPositionLog();
  log.noteStatus({ raw: 120, origin: 1400, film: 1520, hasStream: true });
  const r = log.describeSave({ pos: 1518, dur: 1521, title: 'Haunted.Hotel.S02E03' });
  assert.equal(r.suspect, false);
  assert.match(r.line, /saved 1518s of 1521s/);
  assert.match(r.line, /film 1520s = TV clock 120s \+ offset 1400s/);
});

test('a save that matches the raw TV clock instead of film time is flagged', () => {
  const log = createPositionLog();
  log.noteStatus({ raw: 466, origin: 1055, film: 1521, hasStream: true });
  const r = log.describeSave({ pos: 466, dur: 1521, title: 'E03' });
  assert.equal(r.suspect, true);
  assert.match(r.line, /SUSPECT/);
  assert.match(r.line, /matches the TV clock without the 1055s offset/);
});

test('a save far from the last film position is flagged even without an offset', () => {
  const log = createPositionLog();
  log.noteStatus({ raw: 900, origin: 0, film: 900, hasStream: true });
  const r = log.describeSave({ pos: 300, dur: 1521, title: 'E03' });
  assert.equal(r.suspect, true);
  assert.match(r.line, /600s from the last film position/);
});

test('a save before any reading of the TV says so', () => {
  const r = createPositionLog().describeSave({ pos: 30, dur: 1521, title: 'E03' });
  assert.equal(r.suspect, false);
  assert.match(r.line, /no reading from the TV yet/);
});

test('a status frame with no live stream is reported once per run, not every frame', () => {
  const log = createPositionLog();
  assert.equal(log.noteStatus({ raw: 400, origin: 1055, film: 1455, hasStream: true }), null, 'normal frames log nothing');
  const first = log.noteStatus({ raw: 466, origin: 0, film: 466, hasStream: false });
  assert.match(first, /no live stream/);
  assert.match(first, /TV clock 466s passed on with no offset/);
  assert.equal(log.noteStatus({ raw: 467, origin: 0, film: 467, hasStream: false }), null, 'the same run is not repeated');
  log.noteStatus({ raw: 10, origin: 500, film: 510, hasStream: true });
  assert.match(log.noteStatus({ raw: 12, origin: 0, film: 12, hasStream: false }), /no live stream/, 'a new run is reported again');
});

test('titles are shortened and nothing but the title names the film', () => {
  const log = createPositionLog();
  log.noteStatus({ raw: 10, origin: 0, film: 10, hasStream: true });
  const r = log.describeSave({ pos: 10, dur: 100, title: 'x'.repeat(200), src: 'magnet:?xt=urn:btih:SECRETHASH' });
  assert.ok(!r.line.includes('SECRETHASH'));
  assert.ok(r.line.length < 300);
});
