'use strict';
// Episodes from the Ready screen (mockup tv-redesign/episodes, screens A and B; 2026-12-21, folders, no watched marks).
// The "You stopped here" card gets an Episodes button when the Mac sent a list with its offer; it opens a full list on
// the episode you stopped in. OK on that row resumes it; OK on another asks the Mac to play that file.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const C = require('../webos-receiver/carry-on');
const L = require('../webos-receiver/episode-list');
const proto = require('../src/main/receiver-protocol');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

const EPS = { show: 'Haunted Hotel', season: 'Season 2', now: 5,
  items: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ label: 'Episode ' + n + (n === 6 ? ' · Dante Crowe' : ''), n })) };

test('protocol: an offer may carry its episode list; the TV may answer with a row; anything else is refused', () => {
  const m = proto.lastwatched('s', { title: 'Haunted Hotel · S02E06', positionSec: 1116, durationSec: 1501, at: 1, episodes: EPS });
  assert.equal(m.episodes.items.length, 8);
  assert.equal(proto.parse(proto.serialize(m)).ok, true);
  assert.equal(proto.parse(proto.serialize(Object.assign(m, { episodes: { items: 'x', now: 0 } }))).ok, false);
  assert.equal('episodes' in proto.lastwatched('s', {}), false, 'no offer, no list');
  const ask = proto.carryon('s', { from: 'episode', play: 6 });
  assert.equal(proto.parse(proto.serialize(ask)).ok, true);
  assert.equal(proto.parse(proto.serialize(proto.carryon('s', { from: 'episode' }))).ok, false, 'a row is needed');
  assert.equal(proto.parse(proto.serialize(proto.carryon('s', { from: 'episode', play: -2 }))).ok, false);
});

test('the list opens on the episode you stopped in', () => {
  const m = L.open(EPS, { at: 'now' });
  assert.equal(m.index, 5);
  assert.equal(L.open(EPS).index, 6, 'during a film it still opens on the next one');
});

function page() {
  const els = {}, sent = [], timers = [];
  let now = Date.UTC(2026, 11, 21, 12, 0, 0);
  const mk = (id) => ({ id, hidden: false, textContent: '', className: '', style: {}, attrs: {}, children: [], scrollTop: 0,
    setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] || null; }, removeAttribute(k) { delete this.attrs[k]; },
    appendChild(c) { this.children.push(c); }, set innerHTML(v) { this.children = []; }, focus() { ctx.document.activeElement = this; } });
  const el = (id) => els[id] || (els[id] = mk(id));
  el('carry').hidden = true; el('eplist').hidden = true;
  const ctx = { el, SpritzCarryOn: C, SpritzEpisodeList: L, macLinked: true, macAnswers: false /* an older Mac: no request numbers */, SpritzAnswers: require('../webos-receiver/answers'), authed: true, refusal: null, media: { id: null },
    document: { activeElement: null, body: null, createElement: () => mk('') }, Date: { now: () => now },
    send: (type, body) => { sent.push(JSON.parse(JSON.stringify({ type, body }))); return true; },
    setTimeout: (fn, ms) => { timers.push({ fn, at: now + ms }); return timers.length; }, clearTimeout: (i) => { if (timers[i - 1]) timers[i - 1].fn = null; } };
  ctx.window = ctx;
  vm.createContext(ctx);
  const i = html.indexOf('var lastOffer = null, carryRetry = null'), j = html.indexOf("el('carry-resume').addEventListener");
  vm.runInContext(html.slice(i, j) + '\nthis.offer = noteLastWatched; this.press = carryOn; this.openList = openReadyEpisodes; this.key = readyEpisodesKey;', ctx);
  return { ctx, els, sent };
}
const OFFER = { type: 'lastwatched', title: 'Haunted Hotel · S02E06', positionSec: 1116, durationSec: 1501, at: Date.UTC(2026, 11, 21, 11), episodes: EPS };

test('the card gets Episodes only with a list; the list shows the show, the count and the rows', () => {
  const p = page();
  p.ctx.offer(Object.assign({}, OFFER, { episodes: undefined }));
  assert.equal(p.els['carry-eps'].hidden, true);
  p.ctx.offer(OFFER);
  assert.equal(p.els['carry-eps'].hidden, false);
  p.ctx.openList();
  assert.equal(p.els.eplist.hidden, false);
  assert.equal(p.els['eplist-show'].textContent, 'Haunted Hotel');
  assert.equal(p.els['eplist-meta'].textContent, 'Season 2 · 8 episodes');
  assert.equal(p.els['eplist-rows'].children.length, 8);
  assert.equal(p.els['carry'].hidden, true, 'the list replaces the card while it is up');
});

test('OK on the stopped episode resumes it; Back returns to the card', () => {
  const p = page();
  p.ctx.offer(OFFER); p.ctx.openList();
  assert.equal(p.ctx.key('back'), true);
  assert.equal(p.els.eplist.hidden, true);
  assert.equal(p.els.carry.hidden, false);
  p.ctx.openList(); p.ctx.key('ok');
  assert.deepEqual(p.sent, [{ type: 'carryon', body: { from: 'resume' } }]);
  assert.equal(p.els.eplist.hidden, true);
  assert.equal(p.els['carry-resume'].textContent, 'Starting…');
});

test('OK on another episode asks for that row and the card says it is starting that one', () => {
  const p = page();
  p.ctx.offer(OFFER); p.ctx.openList();
  p.ctx.key('down'); p.ctx.key('ok');
  assert.deepEqual(p.sent, [{ type: 'carryon', body: { from: 'episode', play: 6 } }]);
  assert.equal(p.els['carry-name'].textContent, 'Episode 7');
  assert.equal(p.els['carry-resume'].textContent, 'Starting…');
  assert.equal(p.els['carry-p'].hidden, true, 'no progress bar for another episode');
  assert.equal(p.els['carry-eps'].hidden, true);
  p.ctx.key('ok'); p.ctx.press('resume');
  assert.equal(p.sent.length, 1, 'nothing more is asked while starting');
});

test('markup: the button on the card and the list screen', () => {
  assert.match(html, /<button id="carry-start" type="button">Start over<\/button><button id="carry-eps" type="button" hidden>Episodes<\/button>/);
  assert.match(html, /<div id="eplist" class="body" hidden>/);
  assert.match(html, /<script src="episode-list\.js"><\/script>/);
});

// Seen on the LG (2026-12-21, Haunted Hotel S02): "Episode 3 · The Witch" wrapped to two lines on the focused row,
// beside "You stopped here". A row is one line: the name ends in an ellipsis instead, and rows span the column.
test('a row is one line: the name gets an ellipsis, the row the column width', () => {
  const css = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
  const rule = (sel) => { const i = css.indexOf(sel + ' {'); assert.ok(i >= 0, sel); return css.slice(i, css.indexOf('}', i)); };
  assert.match(rule('#eplist .eprows button'), /width: 100%/);
  assert.match(rule('#eplist'), /right: var\(--safe\); width: auto;/, 'the list spans the screen, not the .body box (1200 px)');
  const name = rule('#eplist .eprows button .ep-name');
  for (const d of [/white-space: nowrap/, /overflow: hidden/, /text-overflow: ellipsis/, /min-width: 0/]) assert.match(name, d);
  assert.match(html, /name\.className = 'ep-name'; name\.textContent = r\.label;/);
});

// Review 2026-12-21 #2: the list stayed up (status hidden, remote captured) after a disconnect or a refusal.
for (const [what, set] of [['the Mac drops', (c) => { c.macLinked = false; }], ['auth is lost', (c) => { c.authed = false; }],
  ['the Mac refuses this TV', (c) => { c.refusal = 'removed'; }]]) {
  test(`the Ready list closes and gives the status back when ${what}`, () => {
    const p = page();
    p.ctx.offer(OFFER); p.ctx.openList();
    assert.equal(p.els.eplist.hidden, false);
    set(p.ctx); p.ctx.paintCarry();
    assert.equal(p.els.eplist.hidden, true);
    assert.equal(p.els.statusbox.style.visibility, '');
    assert.equal(p.ctx.key('down'), false, 'the arrows go back to the screen');
  });
}
test('pairing and find screens close the Ready list first', () => {
  for (const f of ['showPairing', 'showFind']) {
    const s = html.indexOf('function ' + f + '('), body = html.slice(s, html.indexOf('\n}', s));
    assert.match(body, /closeReadyEpisodes\(\)/, f);
  }
});

// Review 2026-12-21 #3, TV half: the Mac re-offers on reconnect and keeps the rows it offered then. An open list
// with other rows would send a row number that now means a different file, so it closes; the same rows keep it.
test('an open list stays for the same rows and closes when a new offer brings different ones', () => {
  const p = page();
  p.ctx.offer(OFFER); p.ctx.openList();
  p.ctx.offer(JSON.parse(JSON.stringify(OFFER)));
  assert.equal(p.els.eplist.hidden, false, 'same rows: the viewer keeps their place');
  const items = OFFER.episodes.items.slice(1);
  p.ctx.offer(Object.assign({}, OFFER, { episodes: Object.assign({}, OFFER.episodes, { items, now: OFFER.episodes.now - 1 }) }));
  assert.equal(p.els.eplist.hidden, true);
});
