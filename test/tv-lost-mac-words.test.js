'use strict';
// The words and the rules of the "isn't answering" card (webos-receiver/lost-mac.js). The page around them is in
// test/tv-waits-for-mac.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const L = require('../webos-receiver/lost-mac');

test('the card names the Mac, says what to do, and asks unless Keep waiting was pressed within the minute', () => {
  const lost = { askAt: 0, backAt: null };
  assert.deepEqual(L.card('Den Mac', lost, 1000), { mark: 'warn', t: 'Den Mac isn\u2019t answering',
    h: 'Wake it and check that Spritz is open. The film carries on when it\u2019s back.', ask: ['wait-keep', 'wait-stop'], still: true });
  assert.equal(L.card(null, lost, 1000).t, 'Your Mac isn\u2019t answering', 'a Mac whose name is not known');
  lost.askAt = L.keep(lost, 1000);
  assert.equal(lost.askAt, 1000 + L.ASK_AGAIN_MS);
  assert.deepEqual(L.card('Den Mac', lost, 2000).ask, [], 'the question is away');
  assert.equal(L.keep(lost, 2000), 0, 'Back while it is away: ask again now');
  assert.deepEqual(L.card('Den Mac', lost, 1000 + L.ASK_AGAIN_MS).ask, ['wait-keep', 'wait-stop'], 'and by itself after the minute');
});

test('the TV stops waiting only when the Mac has been back for ten seconds without sending a film', () => {
  assert.equal(L.gaveUp({ askAt: 0, backAt: null }, 1e9), false, 'however long the Mac is away');
  assert.equal(L.gaveUp({ askAt: 0, backAt: 5000 }, 5000 + L.NO_FILM_MS - 1), false);
  assert.equal(L.gaveUp({ askAt: 0, backAt: 5000 }, 5000 + L.NO_FILM_MS), true);
  assert.equal(L.gaveUp(null, 1), false);
});
