'use strict';
// "You stopped here" on a film that has since left the Mac (LG finding 2026-12-21): Resume made the card vanish with no
// reason, because the Mac only withdrew its offer. Now the Mac says which film is gone and the TV says so briefly.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const C = require('../webos-receiver/carry-on');
const proto = require('../src/main/receiver-protocol');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

function page() {
  const els = {}, timers = [];
  let now = Date.UTC(2026, 11, 21, 12, 0, 0);
  const el = (id) => els[id] || (els[id] = { id, hidden: false, textContent: '', style: {}, attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] || null; }, removeAttribute(k) { delete this.attrs[k]; }, focus() {} });
  el('carry').hidden = true;
  const ctx = { el, SpritzCarryOn: C, macLinked: true, macAnswers: false /* an older Mac: no request numbers */, SpritzAnswers: require('../webos-receiver/answers'), authed: true, refusal: null, media: { id: null },
    document: { activeElement: null }, Date: { now: () => now }, send: () => true,
    setTimeout: (fn, ms) => { timers.push({ fn, at: now + ms }); return timers.length; }, clearTimeout: (i) => { if (timers[i - 1]) timers[i - 1].fn = null; } };
  ctx.window = ctx;
  vm.createContext(ctx);
  const i = html.indexOf('var lastOffer = null, carryRetry = null'), j = html.indexOf("el('carry-resume').addEventListener");
  vm.runInContext(html.slice(i, j) + '\nthis.offer = noteLastWatched; this.press = carryOn;', ctx);
  const advance = (ms) => { now += ms; for (const t of timers) if (t.fn && t.at <= now) { const f = t.fn; t.fn = null; f(); } };
  return { ctx, els, advance, now: () => now };
}
const OFFER = (p) => ({ type: 'lastwatched', title: 'Haunted Hotel · S02E06', positionSec: 1116, durationSec: 1501, at: p.now() - 60000 });

test('Resume on a film that is gone: the card says so for a moment, without buttons, then goes', () => {
  const p = page();
  p.ctx.offer(OFFER(p));
  p.ctx.press('resume');
  p.ctx.offer({ type: 'lastwatched', gone: 'Haunted Hotel · S02E06' });
  assert.equal(p.els.carry.hidden, false, 'the card stays to explain');
  assert.equal(p.els['carry-name'].textContent, 'Haunted Hotel · S02E06');
  assert.equal(p.els['carry-when'].textContent, 'No longer on your Mac');
  assert.equal(p.els['carry-resume'].hidden, true);
  assert.equal(p.els['carry-start'].hidden, true);
  p.advance(5000);
  assert.equal(p.els.carry.hidden, false);
  p.advance(1500);
  assert.equal(p.els.carry.hidden, true, 'then it goes');
  p.ctx.offer(OFFER(p)); // the film comes back later: a fresh offer is a normal card
  assert.equal(p.els['carry-resume'].hidden, false);
  assert.equal(p.els['carry-when'].textContent.includes('No longer'), false);
});

test('without a Resume press, a withdrawn offer just goes (the Mac re-checks on every connect)', () => {
  const p = page();
  p.ctx.offer(OFFER(p));
  p.ctx.offer({ type: 'lastwatched', gone: 'Haunted Hotel · S02E06' });
  assert.equal(p.els.carry.hidden, true);
});

test('protocol: gone is a name on an empty offer; nothing else changes', () => {
  const m = proto.lastwatched('s', { gone: 'Haunted Hotel · S02E06' });
  assert.equal(m.gone, 'Haunted Hotel · S02E06');
  assert.equal('title' in m, false, 'still "nothing to offer"');
  assert.equal(proto.parse(proto.serialize(m)).ok, true);
  assert.equal(proto.parse(proto.serialize(Object.assign(m, { gone: 'x'.repeat(257) }))).ok, false);
  assert.equal('gone' in proto.lastwatched('s', { title: 'F', positionSec: 1, durationSec: 9, at: 1, gone: 'F' }), false, 'never beside an offer');
});
