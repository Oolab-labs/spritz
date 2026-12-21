'use strict';
// Episode picker on the TV during a film (mockup tv-redesign/episodes, screen C; 2026-12-21, no watched marks yet).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const L = require('../webos-receiver/episode-list');
const K = require('../webos-receiver/episode-keys');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const trust = fs.readFileSync(path.join(__dirname, '../webos-receiver/receiver-trust.js'), 'utf8');

const MSG = { type: 'episodes', mediaId: 'm6', show: 'Haunted Hotel', season: 'Season 2', now: 5,
  items: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ label: 'Episode ' + n + (n === 6 ? ' · Dante Crowe' : ''), n })) };

test('the list opens on the next episode, wraps at the ends, and marks the playing one', () => {
  const m = L.open(MSG);
  assert.equal(m.index, 6, 'focus starts on the next episode: Episodes, then OK skips ahead');
  assert.equal(m.heading, 'Haunted Hotel · Season 2');
  assert.deepEqual(L.row(m, 5), { num: '6', label: 'Episode 6 · Dante Crowe', detail: 'Playing' });
  assert.deepEqual(L.row(m, 6), { num: '7', label: 'Episode 7', detail: '' });
  L.move(m, 1); L.move(m, 1); assert.equal(m.index, 0, 'Down past the last wraps to the first');
  L.move(m, -1); assert.equal(m.index, 7);
  const last = L.open(Object.assign({}, MSG, { now: 7 }));
  assert.equal(last.index, 7, 'on the last episode, focus stays on it');
  assert.equal(L.open({ items: [{ label: 'x' }], now: 0 }), null, 'one file: no list');
  const plain = L.open({ items: [{ label: 'Holiday Film', n: null }, { label: 'Another', n: null }], now: 0, show: '', season: '' });
  assert.equal(plain.heading, 'Episodes');
  assert.equal(L.row(plain, 1).num, '2', 'rows without episode numbers count from 1');
  assert.equal(L.scrollFor(m, 0), 0);
  assert.equal(L.scrollFor(m, 7), 7 * L.ROW - 4 * L.ROW, 'the focus line stays put, as in the track sheet');
});

test('a pick shows the Starting card with the episode name', () => {
  const s = K.create();
  K.start(s, 'Episode 7', 1000);
  assert.deepEqual(K.view(s, 1000), { kind: 'starting', k: 'Episode', t: 'Starting Episode 7\u2026', h: '' });
  K.loaded(s); assert.equal(K.view(s, 1001), null);
});

test('the page wires it: button, sheet, message, trust, keys', () => {
  assert.match(html, /<script src="episode-list\.js"><\/script>/);
  assert.match(html, /<button id="tracks-choice" type="button">Audio &amp; subtitles<\/button>\s*<button id="episodes-choice" type="button" hidden>Episodes<\/button>/);
  assert.match(html, /<div id="ep-panel" class="sheet" hidden role="dialog"/);
  assert.match(html, /if \(m\.type === 'episodes'\) return void episodesList\(m\);/);
  assert.match(html, /var controlIds = \['tracks-choice', 'episodes-choice'\];/);
  assert.match(trust, /'episodes': 1/);
});

// The page's own sheet code with fake elements.
function page() {
  const els = {}, sent = [];
  const mk = (id) => ({ id, hidden: false, textContent: '', className: '', children: [], scrollTop: 0, style: {}, focused: false,
    appendChild(c) { this.children.push(c); }, set innerHTML(v) { this.children = []; }, focus() { ctx.document.activeElement = this; }, setAttribute() {} });
  const el = (id) => els[id] || (els[id] = mk(id));
  el('ep-panel').hidden = true; el('episodes-choice').hidden = true;
  const ctx = { el, SpritzEpisodeList: L, SpritzEpisodeKeys: K, media: { id: 'm6' }, epState: null, Date,
    document: { activeElement: null, createElement: () => mk('') },
    send: (type, body) => { sent.push(JSON.parse(JSON.stringify({ type, body }))); return true; },
    showUi() {}, paintEpisodeCard() {}, episodeState() { return ctx.epState || (ctx.epState = K.create()); } };
  ctx.sendAsk = (type, body) => (ctx.send(type, body) ? { req: null } : null); // an older Mac: no request numbers
  vm.createContext(ctx);
  const i = html.indexOf('/* Episodes sheet'), j = html.indexOf('/* end Episodes sheet */');
  assert.ok(i >= 0 && j > i, 'index.html has the Episodes sheet block');
  vm.runInContext(html.slice(i, j) + '\nthis.list = episodesList; this.open = openEpisodes; this.key = episodesKey; this.menu = function () { return epMenu; };', ctx);
  return { ctx, els, sent };
}

test('Episodes appears only for the film the list belongs to; OK on a row asks the Mac and shows Starting', () => {
  const p = page();
  p.ctx.list(Object.assign({}, MSG, { mediaId: 'other' }));
  assert.equal(p.els['episodes-choice'].hidden, true, 'a list for another film shows nothing');
  p.ctx.list(MSG);
  assert.equal(p.els['episodes-choice'].hidden, false);
  p.ctx.open();
  assert.equal(p.els['ep-panel'].hidden, false);
  assert.equal(p.els['ep-options'].children.length, 8);
  assert.equal(p.els['ep-head'].textContent, 'Haunted Hotel · Season 2');
  assert.equal(p.ctx.key('ok'), true);
  assert.deepEqual(p.sent, [{ type: 'episodes', body: { mediaId: 'm6', play: 6 } }]);
  assert.equal(p.els['ep-panel'].hidden, true, 'the sheet closes; the film plays on until the next one arrives');
  assert.equal(K.view(p.ctx.epState, Date.now()).t, 'Starting Episode 7\u2026');
});

test('OK on the playing episode, or Back, just closes', () => {
  const p = page();
  p.ctx.list(MSG); p.ctx.open();
  p.ctx.key('up');
  assert.equal(p.ctx.menu().index, 5);
  p.ctx.key('ok');
  assert.equal(p.sent.length, 0);
  assert.equal(p.ctx.menu(), null);
  p.ctx.open(); p.ctx.key('back');
  assert.equal(p.ctx.menu(), null);
  assert.equal(p.sent.length, 0);
});

// Review 2026-12-21 #5: with the Mac unreachable, OK showed "Starting Episode 7…" for 15 s and nothing came.
test('OK while the Mac is unreachable says nothing is starting and keeps the sheet', () => {
  const p = page();
  p.ctx.send = () => false;
  p.ctx.list(MSG); p.ctx.open();
  assert.equal(p.ctx.key('ok'), true);
  assert.equal(p.ctx.epState, null, 'no Starting card');
  assert.equal(p.els['ep-panel'].hidden, false, 'the sheet stays, so Back or another try still works');
});
