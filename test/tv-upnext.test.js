'use strict';
// Up Next on the TV (design A, chosen 2026-12-09; mockup assessment-2026-12/tv-upnext/mockups.html). Before this,
// an episode that ended on the Spritz TV app sent the TV home at once while the Up Next card counted down on the
// Mac only. Now the Mac keeps the TV on the ended film, shows the same card there each second, and either side's
// answer answers both: OK plays the next episode now, Back cancels.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const withTvRequest = require('./helpers/tv-request-ctx');
const fs = require('fs'), path = require('path'), vm = require('vm');
const proto = require('../src/main/receiver-protocol');

// ---- protocol ----------------------------------------------------------------------------------

test('the Mac can tell the TV about Up Next, and close it', () => {
  const m = proto.upnext('sid', { title: 'Show S01E02', detail: 'Next in this folder', left: 8, seconds: 8, still: false });
  assert.equal(m.type, 'upnext');
  assert.equal(m.title, 'Show S01E02');
  assert.equal(m.left, 8);
  assert.ok(proto.parse(JSON.stringify(m)).ok);
  const close = proto.upnext('sid', { close: true });
  assert.equal(close.close, true);
  assert.ok(proto.parse(JSON.stringify(close)).ok);
  assert.ok(proto.POST_AUTH_ONLY.includes('upnext'), 'never sent to a TV that has not proved itself');
});

test('the TV answers with play or cancel, and nothing else parses', () => {
  for (const choice of ['play', 'cancel']) assert.ok(proto.parse(JSON.stringify(proto.upnextChoice('sid', { choice }))).ok, choice);
  const bad = (fields) => proto.parse(JSON.stringify(Object.assign(proto.envelope('upnext', 'sid', {}), fields))).ok;
  assert.equal(bad({ choice: 'delete' }), false);
  assert.equal(bad({ title: 'x'.repeat(400) }), false);
  assert.equal(bad({ title: 'a', left: -1 }), false);
  assert.equal(bad({ title: 'a', left: 1000 }), false);
  assert.equal(bad({ title: 'a', still: 'yes' }), false);
});

// ---- receiver service: both directions over a real socket ----------------------------------------

test('the service sends Up Next to the TV and reports the TV\'s answer', async () => {
  const svcSrc = fs.readFileSync(path.join(__dirname, '../src/main/receiver-service.js'), 'utf8');
  assert.match(svcSrc, /what === 'upnext'/, 'command() sends upnext');
  assert.match(svcSrc, /h\.on\('upnext'/, 'the TV\'s answer is listened for');
  assert.match(svcSrc, /ev\.emit\('upnext-choice'/);
  const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  assert.match(main, /receivers\.on\('upnext-choice'[^\n]*send\('receiver-event', \{ type: 'upnext'/);
});

// ---- the Mac's card --------------------------------------------------------------------------------

const renderer = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
function body(src, name) {
  const start = src.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name + ' exists');
  let depth = 0, i = src.indexOf('{', start);
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) break; }
  return src.slice(start, i + 1);
}

function mac() {
  const sent = [], log = [];
  const el = () => ({ textContent: '', title: '', style: {}, classList: { toggle() {}, add() {}, remove() {} }, focus() {} });
  const ctx = {
    UPNEXT_SECONDS: 8, STILL_AFTER: 3, STILL_IDLE_MS: 1, UPNEXT_FROM: { folder: 'Next in this folder' },
    upNextEl: el(), upNextKicker: el(), upNextName: el(), upNextFrom: el(), upNextGo: el(), upNextGoLabel: el(), upNextFill: el(), upNextCancel: el(),
    upNext: null, autoAdvances: 0, lastInputAt: Date.now(), sourceIntent: 1, settings: {}, advancing: false, tvAdvance: null, tvUpNext: null,
    st: {}, controls: { classList: { remove() {} } }, document: { body: { style: {} } },
    showIcon() {}, hideSpinner() {}, setInterval: () => 1, clearInterval() {}, idleText: () => '1 min',
    noteInput() {}, goNext: (t) => log.push('go ' + t.title), stop: () => log.push('local stop'),
    soda: { power: { block() {}, unblock() {} }, receiver: { command: (id, what, arg) => { sent.push([id, what, arg]); return Promise.resolve({ ok: true }); } }, fullscreen: { toggle() {} } },
  };
  vm.createContext(withTvRequest(ctx));
  const names = ['countdownWidth', 'offerUpNext', 'tickUpNext', 'closeUpNext', 'acceptUpNext', 'cancelUpNext', 'showEnded', 'sendTvUpNext', 'releaseTvUpNext', 'tvUpNextChoice'];
  vm.runInContext(names.map((n) => body(renderer, n)).join('\n') + '\nthis.api = { ' + names.join(', ') + ' };', ctx);
  return { ctx, sent, log, api: ctx.api };
}

test('an Up Next card for a TV that finished goes to that TV, each second', () => {
  const m = mac();
  m.ctx.tvUpNext = 'lg-1';
  m.api.offerUpNext({ title: 'Show S01E02', from: 'folder', go() {} });
  assert.deepEqual(m.sent[0].slice(0, 2), ['lg-1', 'upnext']);
  assert.equal(m.sent[0][2].title, 'Show S01E02');
  assert.equal(m.sent[0][2].left, 8);
  m.api.tickUpNext();
  assert.equal(m.sent[1][2].left, 7);
});

test('Cancel stops the TV; Play now only closes its card, the next load replaces the film', () => {
  const a = mac(); a.ctx.tvUpNext = 'lg-1';
  a.api.offerUpNext({ title: 'E02', from: 'folder', go() {} });
  a.api.cancelUpNext();
  assert.deepEqual(a.sent.at(-1).slice(0, 2), ['lg-1', 'stop']);
  assert.equal(a.ctx.tvUpNext, null);

  const b = mac(); b.ctx.tvUpNext = 'lg-1';
  b.api.offerUpNext({ title: 'E02', from: 'folder', go() {} });
  b.api.acceptUpNext(false);
  assert.deepEqual(JSON.parse(JSON.stringify(b.sent.at(-1))), ['lg-1', 'upnext', { close: true }]);
  assert.deepEqual(b.log, ['go E02']);
});

test('no next episode: the held TV is let go, as before', () => {
  const m = mac(); m.ctx.tvUpNext = 'lg-1';
  m.api.showEnded();
  assert.deepEqual(m.sent.at(-1).slice(0, 2), ['lg-1', 'stop']);
});

test('the TV\'s answer acts like the same button on the Mac', () => {
  const play = mac(); play.ctx.tvUpNext = 'lg-1';
  play.api.offerUpNext({ title: 'E02', from: 'folder', go() {} });
  play.api.tvUpNextChoice({ receiverId: 'lg-1', choice: 'play' });
  assert.deepEqual(play.log, ['go E02']);

  const cancel = mac(); cancel.ctx.tvUpNext = 'lg-1';
  cancel.api.offerUpNext({ title: 'E02', from: 'folder', go() {} });
  cancel.api.tvUpNextChoice({ receiverId: 'lg-1', choice: 'cancel' });
  assert.equal(cancel.ctx.upNext, null);
  assert.deepEqual(cancel.log, []);

  const other = mac(); other.ctx.tvUpNext = 'lg-1';
  other.api.offerUpNext({ title: 'E02', from: 'folder', go() {} });
  other.api.tvUpNextChoice({ receiverId: 'someone-else', choice: 'play' });
  assert.deepEqual(other.log, [], 'only the TV that holds the card may answer it');
});

test('a TV that finished is held for the card instead of being sent home', () => {
  const fin = body(renderer, 'receiverFinished');
  assert.match(fin, /leaveReceiver\(false, true\)/);
  assert.match(fin, /tvUpNext = target\.id/);
  assert.ok(fin.indexOf('tvUpNext = target.id') < fin.indexOf('onEnded(true)'));
  assert.match(body(renderer, 'leaveReceiver'), /holdTv/);
  assert.match(renderer, /ev\.type === 'upnext'\) tvUpNextChoice\(ev\)/);
});

// ---- the TV's card ---------------------------------------------------------------------------------

const tvCard = () => require('../webos-receiver/upnext.js');

test('the TV card says what it is told (its own words since the home layout: tv-upnext-home-layout.test.js)', () => {
  const UpNext = tvCard();
  const v = UpNext.view({ title: 'Show S01E02', detail: 'Next in this folder', left: 5, seconds: 8, still: false });
  assert.equal(v.kicker, 'Up next in 5');
  assert.equal(v.name, 'Show S01E02');
  assert.equal(v.primary, 'Play now');
  assert.equal(v.secondary, 'Not now');
  assert.equal(v.fill, ((8 - 5 + 1) / 8 * 100) + '%');
  const s = UpNext.view({ title: 'Show S01E05', detail: '3 episodes in a row', left: 8, seconds: 8, still: true });
  assert.equal(s.name, 'Still watching?');
  assert.equal(s.kicker, 'Up next · Show S01E05');
  assert.equal(s.primary, 'Keep watching');
  assert.equal(s.secondary, 'Stop');
  assert.equal(s.fill, null, 'no countdown');
});

test('on the remote: left and right move focus, OK answers, Back cancels', () => {
  const UpNext = tvCard();
  assert.deepEqual(UpNext.key('Right', 0), { focus: 1 });
  assert.deepEqual(UpNext.key('Left', 1), { focus: 0 });
  assert.deepEqual(UpNext.key('Enter', 0), { choice: 'play' });
  assert.deepEqual(UpNext.key('Enter', 1), { choice: 'cancel' });
  assert.deepEqual(UpNext.key('Back', 0), { choice: 'cancel' });
  assert.deepEqual(UpNext.key('Up', 0), {});
});

test('the TV accepts Up Next only from a Mac that has proved itself, and wires the card', () => {
  const trust = require('../webos-receiver/receiver-trust.js');
  assert.equal(trust.accepts('upnext', { authed: true }), true);
  assert.equal(trust.accepts('upnext', { authed: false }), false);
  const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
  assert.match(html, /<script src="upnext\.js"><\/script>/);
  assert.match(html, /m\.type === 'upnext'\) return void showUpNext\(m\)/);
  assert.match(html, /send\('upnext', \{ choice:/);
  assert.match(html, /id="upnext"/);
});

// Found by the second stability hunt (2026-12-09): a Stop from the menu bar, or a file opened by drag-drop, Finder
// or a magnet handoff, closed the Mac card without a key or click on the page, so the held TV was never let go. It
// stayed on the ended film (a "Still watching?" card stayed up for good), and the stale id sent the next local Up
// Next card to that TV and let its remote answer it.
test('Stop, or a new file loading, lets a held TV go', () => {
  const stopBody = body(renderer, 'stop');
  assert.match(stopBody, /closeUpNext\(\); releaseTvUpNext\(\);/, 'stop() releases the TV with the card');
  const loaded = renderer.slice(renderer.indexOf("if (ev.type === 'file-loaded') {"), renderer.indexOf("if (ev.type === 'file-loaded') {") + 400);
  assert.match(loaded, /closeUpNext\(\);\s*releaseTvUpNext\(\);/, 'a newly loaded file releases it too');
});

test('Play now does not stop the TV when the next file loads on the Mac first', () => {
  const m = mac(); m.ctx.tvUpNext = 'lg-1';
  m.api.offerUpNext({ title: 'E02', from: 'folder', go() {} });
  m.api.acceptUpNext(false);
  m.api.releaseTvUpNext(); // what file-loaded now runs as the next episode loads locally before it goes to the TV
  assert.equal(m.sent.filter((s) => s[1] === 'stop').length, 0);
});
