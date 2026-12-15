'use strict';
// "Removed" and "doesn't know this TV" (mockups next-ui `removed`, `forgotten`). The Mac's auth.failed carries a
// reason the TV used to ignore: with no film up it showed the pairing box and "Pairing needed". Now the home screen
// names the Mac and says what happened, with Pair again (focused) and Change Mac. Mid-film keeps today's overlay.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const V = require('../webos-receiver/refusal');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

test('revoked: the Mac removed this TV, and how', () => {
  assert.deepEqual(V.view('revoked', 'Kenny’s MacBook Pro'), {
    h1: 'Kenny’s MacBook Pro removed this TV',
    lede: 'Someone chose Forget for this TV under Devices in Spritz. Pair again to use it with that Mac.',
    conn: 'Kenny’s MacBook Pro · removed' });
  assert.equal(V.view('revoked', '').h1, 'Spritz removed this TV');
});

test('any other reason: the Mac does not know this TV', () => {
  const want = { h1: 'Studio Mac doesn’t know this TV',
    lede: 'Its list of TVs was cleared, or Spritz was set up again. Pair again to carry on.',
    conn: 'Studio Mac · not paired' };
  for (const r of ['unknown receiver', 'no credential', 'no nonce', 'bad proof', undefined, 42]) assert.deepEqual(V.view(r, 'Studio Mac'), want);
  assert.equal(V.view('unknown receiver', null).h1, 'Spritz doesn’t know this TV');
});

test('the TV loads it and shows it on the home screen, not over a film', () => {
  assert.match(html, /<script src="refusal\.js"><\/script>/);
  assert.match(html, /<h1 id="hint">Waiting for Spritz<\/h1>\n\s*<p class="lede" id="lede" hidden><\/p>/);
  const h = html.slice(html.indexOf("if (m.type === 'auth.failed') {"), html.indexOf("if (m.type === 'pair.challenge') {"));
  assert.match(h, /if \(!media\.id && readToken\(\)\) \{/);
  assert.match(h, /refusalView = SpritzRefusal\.view\(m\.reason, macNameText\(\)\);/);
  assert.match(h, /refusalOffersRepair = true;/);
  assert.match(h, /el\('pair-again'\)\.focus\(\)/);
  assert.match(h, /if \(media\.id && readToken\(\)\) \{ showRemovedOver\(m\.reason\); return; \}/, 'a film gets its own card (tv-removed-over-film.test.js)');
  assert.match(html, /el\('lede'\)\.textContent = rv \? rv\.lede : '';/);
  assert.doesNotMatch(html, /el\('lede'\)\.innerHTML/);
});
