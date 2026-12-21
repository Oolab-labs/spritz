'use strict';
// "You stopped here" while the Mac starts the film (fix 2026-12-17). Measured on the LG: Resume on a torrent took about
// 12 s to reach the TV (5 s of torrent metadata, 7 s for the first piece), and the card came back after 10 s with live
// buttons, so a second OK would have asked again. Now the card says it is starting and ignores OK until the film
// arrives, the Mac sends a new offer, or a minute passes, when it comes back with a line saying the Mac did not start it.
// Runs the page's own carry-on section (index.html) with fake elements, and the real carry-on.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const C = require('../webos-receiver/carry-on');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const START = 'var lastOffer = null, carryRetry = null';
const END = "el('carry-resume').addEventListener";

function page() {
  const els = {}, sent = [], timers = [];
  let now = Date.UTC(2026, 11, 17, 12, 0, 0);
  const el = (id) => els[id] || (els[id] = { id, hidden: false, textContent: '', style: {}, attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] || null; }, removeAttribute(k) { delete this.attrs[k]; }, focus() {} });
  el('carry').hidden = true;
  const ctx = { el, SpritzCarryOn: C, macLinked: true, macAnswers: false /* an older Mac: no request numbers */, SpritzAnswers: require('../webos-receiver/answers'), authed: true, refusal: null, media: { id: null },
    document: { activeElement: null }, Date: { now: () => now },
    send: (type, body) => { sent.push(JSON.parse(JSON.stringify({ type, body }))); return true; }, // plain objects, not the sandbox's
    setTimeout: (fn, ms) => { timers.push({ fn, at: now + ms }); return timers.length; }, clearTimeout: (i) => { if (timers[i - 1]) timers[i - 1].fn = null; } };
  ctx.window = ctx;
  vm.createContext(ctx);
  const i = html.indexOf(START), j = html.indexOf(END);
  assert.ok(i >= 0 && j > i, 'index.html has the carry-on section');
  vm.runInContext(html.slice(i, j) + '\nthis.offer = noteLastWatched; this.press = carryOn; this.paint = paintCarry;' +
    '\nthis.arrived = typeof carryFilmArrived === "function" ? carryFilmArrived : function () {};', ctx);
  const advance = (ms) => { now += ms; for (const t of timers) if (t.fn && t.at <= now) { const f = t.fn; t.fn = null; f(); } };
  return { ctx, els, sent, advance, now: () => now };
}
const OFFER = (p) => ({ type: 'lastwatched', title: 'Haunted Hotel · S02E06', positionSec: 1116, durationSec: 1501, at: p.now() - 60000 });

test('Resume asks once; the card then says it is starting and OK asks nothing more', () => {
  const p = page();
  p.ctx.offer(OFFER(p));
  assert.equal(p.els.carry.hidden, false);
  p.ctx.press('resume');
  assert.deepEqual(p.sent, [{ type: 'carryon', body: { from: 'resume' } }]);
  assert.equal(p.els.carry.hidden, false, 'the card stays, saying what is happening');
  assert.equal(p.els['carry-resume'].textContent, 'Starting…');
  assert.equal(p.els['carry-start'].hidden, true);
  p.ctx.press('resume'); p.ctx.press('start');
  assert.equal(p.sent.length, 1, 'a second OK while starting asks nothing');
});

test('12 s into a slow torrent start the card is still starting, not offering Resume again', () => {
  const p = page();
  p.ctx.offer(OFFER(p));
  p.ctx.press('resume');
  p.advance(12000);
  assert.equal(p.els['carry-resume'].textContent, 'Starting…');
  p.ctx.press('resume');
  assert.equal(p.sent.length, 1);
});

test('the film arriving ends the wait: the card goes, and a later timeout does nothing', () => {
  const p = page();
  p.ctx.offer(OFFER(p));
  p.ctx.press('resume');
  p.advance(13000);
  p.ctx.media.id = 'film-1'; p.ctx.arrived(); p.ctx.paint();
  assert.equal(p.els.carry.hidden, true);
  p.advance(60000);
  p.ctx.media.id = null; p.ctx.paint(); // the film stopped, the Mac has not sent its new offer yet
  assert.equal(p.els.carry.hidden, true, 'the spent offer is not shown again, starting or not');
  p.ctx.offer(OFFER(p)); // the Mac's new offer after the film
  assert.equal(p.els['carry-resume'].textContent, 'Resume');
});

test('after a minute with no film the card comes back, says the Mac did not start it, and asks again on OK', () => {
  const p = page();
  p.ctx.offer(OFFER(p));
  p.ctx.press('resume');
  p.advance(C.WAIT_MS);
  assert.equal(p.els.carry.hidden, false);
  assert.equal(p.els['carry-resume'].textContent, 'Resume');
  assert.equal(p.els['carry-start'].hidden, false);
  assert.match(p.els['carry-when'].textContent, /didn.t start/);
  p.ctx.press('start');
  assert.deepEqual(p.sent[1], { type: 'carryon', body: { from: 'start' } });
});

test('a new offer from the Mac while starting is the Mac\'s answer: the card shows it as usual', () => {
  const p = page();
  p.ctx.offer(OFFER(p));
  p.ctx.press('resume');
  p.ctx.offer(Object.assign(OFFER(p), { positionSec: 1200 }));
  assert.equal(p.els['carry-resume'].textContent, 'Resume');
  assert.doesNotMatch(p.els['carry-when'].textContent, /didn.t start/);
  p.ctx.press('resume');
  assert.equal(p.sent.length, 2);
});

test('the wait is a minute, and a film\'s load tells the card it arrived', () => {
  assert.equal(C.WAIT_MS, 60000);
  assert.match(html, /media = \{ id: m\.mediaId \|\| null, epoch: m\.epoch \|\| null, url: m\.url \|\| '', title: m\.title \|\| '' \};\n\s*carryFilmArrived\(\);/);
});
