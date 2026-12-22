'use strict';
// Review 2026-12-15 (bugs 7 and 8), run over the TV's real stop() and status line.
// - A film ending or being replaced takes its notice, its "switching audio" note and an open timing panel with it,
//   and an unconfirmed timing change is not sent for the next film.
// - "Removed this TV" over a film, then the film stops: home shows the reason and Pair again, not "Ready to play".
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const fn = (name) => { const i = html.indexOf('function ' + name + '('); assert.ok(i >= 0, name); return html.slice(i, html.indexOf('\n}\n', i) + 3); };

function tv() {
  const elements = {}, sent = [];
  const el = (id) => elements[id] || (elements[id] = { id, hidden: false, style: {}, textContent: '', className: '',
    focus() {}, blur() {}, removeAttribute() {}, load() {}, pause() {} });
  const ctx = {
    el, document: { activeElement: null }, sent, video: el('video'),
    send: (type, body) => sent.push([type, body]), report() {},
    hideUpNext() {}, clearNowTitle() {}, cancelPendingSeek() {}, subtitleLoader: null, clearSubtitles() {},
    clearMetadataLoad() {}, cancelPendingStart() {}, clearTimeout() {}, applySubtitleDelay() {},
    upNextHandoff: false, failUp: false, rmOverUp: false,
    media: { id: 'film-a', subDelay: 0.7 }, timingOpen: true, timingStart: 0,
    toastIcon: 'clock', toastTimer: 0, switchingAudio: 'Japanese',
    refusal: null, refusalView: null, refusalOffersRepair: false, macLinked: true, connMoment: null,
    macNameText: () => 'Kenny’s MacBook Pro', connectedMoment: (w) => { w(); return { cancel() {} }; }
  };
  ctx.episodeMissed = () => {}; // the episode card: tv-request-answers.test.js
  vm.createContext(ctx);
  vm.runInContext(['closeTiming', 'clearToast', 'hideRemovedOver', 'refreshIdleActions', 'setConn', 'paintBadge', 'stop'].map(fn).join('\n'), ctx);
  const extra = html.indexOf('function dropFilmPanels(');
  if (extra >= 0) vm.runInContext(fn('dropFilmPanels'), ctx);
  return ctx;
}

test('stopping takes the film’s notice, audio note and open timing panel with it, unsent', () => {
  const t = tv();
  t.el('nudge').hidden = false; t.el('toast').hidden = false;
  t.stop();
  assert.equal(t.timingOpen, false);
  assert.equal(t.el('nudge').hidden, true, 'the timing panel closed');
  assert.equal(t.el('toast').hidden, true, 'the notice went with the film');
  assert.equal(t.switchingAudio, null);
  assert.deepEqual(t.sent, [], 'an unconfirmed timing change is not sent');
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
  const t = tv();
  t.timingOpen = false;
  t.refusal = 'Kenny’s MacBook Pro removed this TV';
  t.refusalView = { h1: t.refusal, lede: 'It was removed under Devices in Spritz.', eyebrow: 'Not connected', tone: 'warn', conn: 'Kenny’s MacBook Pro' };
  t.refusalOffersRepair = true; t.macLinked = false;
  t.stop();
  assert.equal(t.el('hint').textContent, t.refusal, 'not "Ready to play"');
  assert.equal(t.el('statusactions').hidden, false, 'Pair again / Change Mac are offered');
});

test('a plain stop still says Ready to play and offers nothing', () => {
  const t = tv(); t.timingOpen = false;
  t.stop();
  assert.equal(t.el('hint').textContent, 'Ready to play');
  assert.equal(t.el('statusactions').hidden, true);
});
