'use strict';

// The same picture keeps its token (seen on the LG, 2026-12-31).
//
//   Each time the Mac sent a TV its list, it named every film's big picture again, and each naming made a new token
//   for a picture that had not changed. A token is the picture's address, so the TV fetched the same picture again
//   (41 ms on the LG, and about 150 KB each time), and the old address stopped working under it.
//   Now putting the same picture for the same film gives the token it already has. A different picture of that film
//   still gets a new one, and the old one still stops working.
//
// The real table (tv-stills.js), and the whole TV page for what the TV does with a token it already has.

const { test } = require('node:test'), assert = require('node:assert/strict');
const { createStills } = require('../src/main/tv-stills');
const { tv } = require('./helpers/tv-page');

const jpeg = (text) => Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.from(text)]);
let n = 0; const table = (opts) => createStills(Object.assign({ newToken: () => (++n).toString(16).padStart(32, '0') }, opts));

test('the same picture of the same film keeps its token, and its address keeps working', () => {
  const s = table(), first = s.put('tv|a', jpeg('frame at 26:10'));
  assert.equal(s.put('tv|a', jpeg('frame at 26:10')), first, 'the bytes are compared, not the buffer');
  assert.equal(s.size(), 1);
  assert.deepEqual(s.get(first), jpeg('frame at 26:10'));
  assert.equal(s.tokenOf('tv|a'), first);
});

test('a different picture of that film gets a new token, and the old one stops working', () => {
  const s = table(), first = s.put('tv|a', jpeg('frame at 26:10')), second = s.put('tv|a', jpeg('frame at 31:42'));
  assert.notEqual(second, first);
  assert.equal(s.get(first), null);
  assert.deepEqual(s.get(second), jpeg('frame at 31:42'));
});

test('the same bytes for another film, or on another TV, are another picture', () => {
  const s = table(), a = s.put('tv|a', jpeg('black frame'));
  assert.notEqual(s.put('tv|b', jpeg('black frame')), a);
  assert.notEqual(s.put('den|a', jpeg('black frame')), a);
  assert.equal(s.size(), 3);
});

test('a picture that is named again counts as new for "the oldest goes first"', () => {
  const s = table({ maxCount: 2 }), a = s.put('tv|a', jpeg('frame a')), b = s.put('tv|b', jpeg('frame b'));
  assert.ok(a && b);
  assert.equal(s.put('tv|a', jpeg('frame a')), a);       // the list was sent again: a is in use
  const c = s.put('tv|c', jpeg('frame c'));              // a third: the one not named for longest goes
  assert.deepEqual([s.get(a) !== null, s.get(b) !== null, s.get(c) !== null], [true, false, true]);
});

test('the TV does not fetch a picture again when it is named under the token it has', () => {
  const t = tv(); t.run("macAnswers = true; localStorage.setItem('spritz.macName', 'Living Room Mac'); macHost = '192.168.1.50'; PORT = 49152; setConn(true, null)"); t.tick(3000);
  const film = { type: 'lastwatched', id: 'a'.repeat(16), title: 'Example Show · S01E05', positionSec: 1560, durationSec: 2520, at: 1e6 };
  const named = { type: 'laststill', id: film.id, still: '1a'.repeat(16) };
  t.msg(film); t.msg(named); t.images[0].onload();
  t.msg(film); t.msg(named);                             // the list again, the same picture under the same token
  assert.equal(t.images.length, 1, 'one fetch');
  assert.equal(t.el('still').className, 'on', 'and the picture stays up');
});
