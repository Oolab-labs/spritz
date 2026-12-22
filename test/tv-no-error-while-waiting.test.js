'use strict';
// The viewer picked an episode and the old one's stream died before the new one came: the TV said "Can't play … This TV
// stopped with an error" over a request that was going fine (logs 2026-12-21/22, scope X5). While the Mac is working on
// the request, the card stays up on black. If the request then fails, the screen says which episode and why.
// Runs the page's own code (episode card, error handler, error screen, remote keys) with fake elements.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const K = require('../webos-receiver/episode-keys'), A = require('../webos-receiver/answers');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const cut = (from, to) => { const a = html.indexOf(from), b = html.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return html.slice(a, b); };
const fn = (name) => { const a = html.indexOf('function ' + name + '('); assert.ok(a >= 0, name); let d = 0, i = html.indexOf('{', a); for (; ; i++) { if (html[i] === '{') d++; else if (html[i] === '}' && --d === 0) break; } return html.slice(a, i + 1); };

function page({ linked = true, req = 7 } = {}) {
  const els = {}, sent = [], on = {}, doc = {}; let now = 1000, timer = null;
  const el = (id) => els[id] || (els[id] = { id, hidden: true, textContent: '', className: '', style: {}, blur() {}, addEventListener(n, f) { this['on' + n] = f; }, focus() { ctx.document.activeElement = this; } });
  const base = {
    el, sent, Date: { now: () => now }, setTimeout: (f, ms) => { timer = { f, at: now + ms }; return timer; }, clearTimeout: (t) => { if (t === timer) timer = null; },
    SpritzEpisodeKeys: K, SpritzAnswers: A, SpritzNameBreaks: undefined, macLinked: linked, startMedia: { id: 'e4', epoch: null, title: 'Show · S01E04' }, flags: {}, lastState: 'playing',
    video: { error: { code: 4, message: 'Format error' }, addEventListener: (n, f) => { on[n] = f; }, pause() {}, removeAttribute() {}, load() {} },
    document: { body: {}, activeElement: null, addEventListener: (n, f) => { doc[n] = f; } }, KEY: null, upNextUp: null, upNextHandoff: false, uiTimer: null, refusal: null, subtitleLoader: null,
    launch: null, carryMissed: '', lastTrackKind: '', switchingAudio: null, isNaN, isFinite, Math, String, window: {}, SpritzRemoteActivity: undefined, trackMenu: null, epCancelUp: false,
    send: (type, f) => { sent.push([type, JSON.parse(JSON.stringify(f || {}))]); return true; }
  };
  const quiet = () => undefined;
  const ctx = new Proxy(base, { has: () => true, get: (t, k) => k in t ? t[k] : k in globalThis ? globalThis[k] : quiet, set: (t, k, v) => { t[k] = v; return true; } });
  el('home').style.display = 'none'; el('stage').style.display = 'block'; el('pairbox').style.display = 'none'; el('fail'); el('fail-back'); el('ep-cancel');
  const code = fn('report') + cut('/* CH+ / CH\u2212 change episode (episode-keys.js', '/* end CH+ / CH\u2212 */') + fn('stop') + fn('requestAnswer') + fn('showFailure') + fn('showPlaybackError') + fn('carryAnswer').replace(/\{[\s\S]*\}/, '{}') +
    cut('/* Every media event the first hardware round needs', '/* One second while playing.') +
    cut('var KEY = { OK: 13', '/* Remote use tells') + fn('filmPanelOpen') + cut("document.addEventListener('keydown'", '\n});') + '\n});' +
    'this.api = { answer: requestAnswer, card: function () { return epState; }, load: episodeLoaded, media: function () { return media; } };';
  // `with` lets the page's globals fall through to the fakes above; its own names stay its own.
  const api = vm.runInNewContext('(function (page) { with (page) { return (function () { var media = startMedia; ' + code + ' return this.api; }).call({}); } })')(ctx);
  const card = () => { api.answer({ request: 'none' }); return api.card() ; };
  const pick = () => { card(); K.start(api.card(), 'Episode 5', now); if (req !== null) K.track(api.card(), req, now); api.answer({ request: 'episodes', req, state: 'working' }); };
  return { els, sent, api, pick, die: () => on.error(), answer: (state, reason) => api.answer({ request: 'episodes', req, state, reason }),
    pass: (ms) => { const end = now + ms; while (timer && timer.at <= end) { const t = timer; timer = null; now = t.at; t.f(); } now = end; },
    key: (k) => { const e = { keyCode: k, preventDefault() { this.done = true; }, stopPropagation() {} }; doc.keydown(e); return !!e.done; } };
}
const BACK = 461, OK = 13;

test('the old stream dies while the next episode is coming: the card stays, no "Can\'t play"', () => {
  const p = page(); p.pick(); assert.equal(p.els.epcard.hidden, false);
  p.die();
  assert.notEqual(p.els.fail.hidden, false, '"Can\'t play" over a request that is going fine');
  assert.equal(p.els.epcard.hidden, false); assert.equal(p.els['ep-t'].textContent, 'Episode 5');
  assert.equal(p.els.stage.style.display, 'block', 'on black, not the Ready screen');
  assert.equal(p.api.media().id, null, 'and the TV does not claim to hold the old film');
  assert.ok(p.sent.some((m) => m[0] === 'error' && m[1].mediaId === 'e4' && m[1].fatal), 'the Mac still hears of it');
});

test('no request, an older Mac, or a Mac that has gone: the error shows as before', () => {
  const a = page(); a.die(); assert.equal(a.els.fail.hidden, false);
  const b = page({ req: null }); b.pick(); b.die(); assert.equal(b.els.fail.hidden, false, 'its card has only a timer: nothing would replace the black');
  const c = page({ linked: false }); c.pick(); c.die(); assert.equal(c.els.fail.hidden, false);
});

for (const dead of [true, false]) {
  test('the episode does not start (' + (dead ? 'old stream already gone' : 'old one still playing') + '): the old one stops and the TV says why', () => {
    const p = page(); p.pick(); if (dead) p.die();
    p.answer('failed', 'prepare');
    assert.equal(p.els.fail.hidden, false);
    assert.equal(p.els['fail-title'].textContent, 'Episode 5', 'the episode picked, not the one left');
    assert.equal(p.els['fail-eyebrow'].textContent, 'Didn\u2019t start');
    assert.equal(p.els['fail-code'].textContent, 'Your Mac couldn\u2019t send it to this TV. Try again.');
    assert.equal(p.els['fail-lede'].hidden, true, 'not "This TV stopped with an error"');
    assert.equal(p.els.epcard.hidden, true, 'said once');
    assert.equal(p.els.stage.style.display, 'block'); assert.equal(p.els.home.style.display, 'none');
    assert.equal(p.api.media().id, null); assert.equal(p.sent.filter((m) => m[0] === 'state').pop()[1].state, 'idle');
    p.key(BACK); assert.equal(p.els.fail.hidden, true); assert.equal(p.els.home.style.display, 'flex');
  });
}

test('a Mac that goes quiet during the gap: the screen says so instead of staying black', () => {
  const p = page(); p.pick(); p.die(); p.pass(A.WORKING_MS + 1000);
  assert.equal(p.els.fail.hidden, false); assert.equal(p.els['fail-code'].textContent, 'Your Mac isn\u2019t answering. Check that Spritz is open.');
});

test('refused while the film plays: the film plays on, the card says why', () => {
  const p = page(); p.pick(); p.answer('refused', 'changed');
  assert.notEqual(p.els.fail.hidden, false); assert.equal(p.api.media().id, 'e4'); assert.equal(p.els.epcard.hidden, false);
});

test('the remote during the gap: Back cancels, OK cancels once Cancel is up, nothing else leaves', () => {
  const p = page(); p.pick(); p.die();
  assert.equal(p.key(OK), true); assert.equal(p.key(37), true); assert.ok(!p.sent.some((m) => m[0] === 'cancel'));
  p.key(BACK);
  assert.deepEqual(p.sent.find((m) => m[0] === 'cancel')[1], { req: 7 }); assert.equal(p.els.home.style.display, 'flex');
  const q = page(); q.pick(); q.die(); q.pass(A.SLOW_MS + 100);
  assert.equal(q.els['ep-acts'].hidden, false); q.key(OK); assert.ok(q.sent.some((m) => m[0] === 'cancel'));
});

test('the next film arrives: the gap is over, and a later error is that film\'s own', () => {
  const p = page(); p.pick(); p.die(); p.api.load(); assert.equal(p.els.epcard.hidden, true);
  p.die(); assert.equal(p.els.fail.hidden, false);
});
