'use strict';
// Review 2026-12-15 (bugs 7 and 8), run over the whole TV page.
// - A film ending or being replaced takes its notice, its "switching audio" note and an open timing panel with it,
//   and an unconfirmed timing change is not sent for the next film.
// - "Removed this TV" over a film, then the film stops: home shows the reason and Pair again, not "Ready to play".
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { tv, film, said } = require('./helpers/tv-page');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

test('stopping takes the film’s notice, audio note and open timing panel with it, unsent', () => {
  const t = tv(); film(t);
  t.run("showToast(SpritzNotices.autoplayBlocked()); switchingAudio = 'Japanese'"); assert.ok(said(t));
  t.run('openTiming()'); t.press('RIGHT'); assert.equal(t.run('timingOpen'), true); t.sent.length = 0;
  t.run('stop()');
  assert.equal(t.run('timingOpen'), false);
  assert.equal(t.el('nudge').hidden, true, 'the timing panel closed');
  assert.equal(said(t), null, 'the notice went with the film');
  assert.equal(t.run('switchingAudio'), null);
  assert.deepEqual([...new Set(t.sent.map((m) => m[0]))], ['state'], 'an unconfirmed timing change is not sent');
});

test('a new film closes the old film’s timing panel without sending it for the new one', () => {
  const i = html.indexOf('function load(');
  const body = html.slice(i, html.indexOf('\n}\n', i));
  assert.doesNotMatch(body, /closeTiming\(true\)/, 'load must not keep (and send) the old panel against the new film');
  assert.match(body, /dropFilmPanels\(\)/);
  assert.match(html.slice(html.indexOf('function showFailure('), html.indexOf('\n}\n', html.indexOf('function showFailure('))), /dropFilmPanels\(\)/,
    'the panel does not sit over "Can’t play"');
});

test('removed over a film, then stopped: home keeps the reason and offers Pair again', () => {
  const t = tv(); film(t);
  const reason = 'Kenny’s MacBook Pro removed this TV';
  t.w.__view = { h1: reason, lede: 'It was removed under Devices in Spritz.', eyebrow: 'Not connected', tone: 'warn', conn: 'Kenny’s MacBook Pro' };
  t.run('refusalView = __view; refusal = __view.h1; refusalOffersRepair = true; macLinked = false; stop()');
  assert.equal(t.el('hint').textContent, reason, 'not "Ready to play"');
  assert.equal(t.el('statusactions').hidden, false, 'Pair again / Change Mac are offered');
});

test('a plain stop still says Ready to play and offers nothing', () => {
  const t = tv(); film(t); t.run('stop()');
  assert.equal(t.el('hint').textContent, 'Ready to play');
  assert.equal(t.el('statusactions').hidden, true);
});
