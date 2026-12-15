'use strict';
// Removed while a film plays (mockup next-ui `removedfilm`; decision 2026-12-15: the film carries on). The Mac keeps a
// revoked TV's stream open on purpose, and anything on the network can say auth.failed, so the film is not paused.
// A card over the film says which Mac and why, with Not now (focused: a stray OK keeps the film) and Pair again.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const V = require('../webos-receiver/refusal');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

test('the words over a film say the film carries on', () => {
  assert.deepEqual(V.overFilm('revoked', 'Studio Mac'), {
    h1: 'Studio Mac removed this TV', lede: 'The film keeps playing. Pair again to control it from that Mac.' });
  assert.equal(V.overFilm('unknown receiver', '').h1, 'Spritz doesn’t know this TV');
});

test('the card: markup, Not now first, and nothing touches the video', () => {
  assert.match(html, /<div id="rmover" hidden><div class="eyebrow warn">Not connected<\/div><h1 id="rm-h1"><\/h1><p class="lede" id="rm-lede"><\/p><div class="btnrow"><button id="rm-later" type="button">Not now<\/button><button id="rm-pair" type="button">Pair again<\/button><\/div><\/div>/);
  const f = html.slice(html.indexOf('function showRemovedOver('), html.indexOf('function hideRemovedOver('));
  assert.match(f, /el\('rm-later'\)\.focus\(\)/);
  assert.doesNotMatch(f, /video\.|pause|stop\(/);
  const h = html.slice(html.indexOf("if (m.type === 'auth.failed') {"), html.indexOf("if (m.type === 'pair.challenge') {"));
  assert.match(h, /if \(media\.id && readToken\(\)\) \{ showRemovedOver\(m\.reason\); return; \}/);
  assert.doesNotMatch(h, /video\.pause/);
});

test('the remote: Left/Right choose, OK answers, Back is Not now; the media keys still reach the film', () => {
  const AT = "if (typeof rmOverUp !== 'undefined' && rmOverUp) {";
  const k = html.slice(html.indexOf(AT), html.indexOf(AT) + 700);
  assert.match(k, /k === KEY\.BACK \|\| k === 27\) hideRemovedOver\(\)/);
  assert.match(k, /if \(rmFocus\) \{ pairAgainOverFilm\(\); \} else \{ hideRemovedOver\(\); \}/);
  const media = html.indexOf('// Dedicated media keys always work'), at = html.indexOf(AT);
  assert.ok(media > 0 && at > media, 'the media keys come first');
});
