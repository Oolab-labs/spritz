'use strict';
// Stop on the TV remote while the next episode is still opening on the Mac (streaming assessment 2026-12-21, X2).
// The Mac had already let go of the TV, so the TV's Stop was dropped and the episode started there anyway. Now the
// hand-off is called off: the episode opens on the Mac, paused. Runs the real main and renderer code.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const withTvRequest = require('./helpers/tv-request-ctx');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const renderer = read('src/renderer/renderer.js'), main = read('src/main/main.js');
function block(source, start) {
  const at = source.indexOf(start);
  assert.notEqual(at, -1, start);
  let depth = 0, i = source.indexOf('{', source.indexOf(')', at));
  for (; i < source.length; i++) { if (source[i] === '{') depth++; else if (source[i] === '}' && --depth === 0) break; }
  return source.slice(at, i + 1);
}

function mac() {
  const calls = [];
  let onEvent = null;
  const ctx = {
    sourceIntent: 1, receiverAdvanceId: null, receiverSelection: 0, engine: 'mpv', upNext: null, tvUpNext: null,
    activeReceiver: { id: 'lg', mediaId: 'm1', confirmed: true }, receiverTargets: [{ id: 'lg', name: 'LG', status: 'online' }],
    receiverTargetRevision: 0, noteInput() {}, renderReceivers() {}, renderHomeDevices() {}, refreshCast() {}, wirePairForm() {},
    episodeTarget: async () => ({ title: 'E02', go: () => calls.push('open E02') }),
    leaveReceiver: () => { ctx.activeReceiver = null; },
    playOnReceiver: async (r) => { calls.push('play on ' + r.id); },
    toast: (t) => calls.push('toast ' + t),
    soda: { player: { pause: () => calls.push('pause here') }, receiver: { command: async () => ({ ok: true }), onEvent: (f) => { onEvent = f; } } }
  };
  vm.createContext(withTvRequest(ctx));
  const listener = block(renderer, 'soda.receiver.onEvent((ev) => {') + ');';
  // Only what the renderer itself declares beside the hand-off, so the test follows its constants.
  const decl = (renderer.match(/^const STOPPED_ON_TV = .*$/m) || [''])[0].replace('const ', 'var ');
  const stopped = renderer.includes('function receiverStopped(') ? block(renderer, 'function receiverStopped(') : '';
  vm.runInContext([decl, block(renderer, 'async function tvEpisode('), block(renderer, 'async function continueOnReceiver('), stopped, listener].join('\n'), ctx);
  // file-loaded's own rule: a pending hand-off is acted on once the film has loaded.
  const loaded = async () => { if (ctx.receiverAdvanceId) await ctx.continueOnReceiver(0); };
  return { ctx, calls, loaded, event: (e) => onEvent(e) };
}

// main's own listener for the service event, with what it sends to the window recorded.
function mainSends(event) {
  const sent = [], retired = [];
  const ctx = { receivers: { on: (n, f) => { ctx.f = f; }, announceLast() {} }, send: (c, m) => sent.push(m),
    retireReceiverRequest: (id) => retired.push(id), setTimeout() {} };
  vm.createContext(withTvRequest(ctx));
  vm.runInContext(block(main, "receivers.on('playback-stopped', ({ receiverId, mediaId, closed, lost }) => {") + ');', ctx);
  ctx.f(event);
  return { sent: JSON.parse(JSON.stringify(sent)), retired };
}

test('Stop on the TV while the next episode opens: it stays on the Mac, paused', async () => {
  const m = mac();
  await m.ctx.tvEpisode({ receiverId: 'lg', dir: 'next', go: true });
  for (const e of mainSends({ receiverId: 'lg' }).sent) m.event(e);
  await m.loaded();
  assert.ok(!m.calls.includes('play on lg'), 'the TV was stopped; nothing starts on it');
  assert.ok(m.calls.includes('pause here'), 'nor does it start playing aloud on the Mac');
  assert.ok(m.calls.some((c) => /^toast .*TV/.test(c)), 'the Mac says why it is paused');
});

test('no Stop: the next episode goes to the TV as before', async () => {
  const m = mac();
  await m.ctx.tvEpisode({ receiverId: 'lg', dir: 'next', go: true });
  await m.loaded();
  assert.ok(m.calls.includes('play on lg'));
});

test('another TV stopping changes nothing', async () => {
  const m = mac();
  await m.ctx.tvEpisode({ receiverId: 'lg', dir: 'next', go: true });
  for (const e of mainSends({ receiverId: 'other' }).sent) m.event(e);
  await m.loaded();
  assert.ok(m.calls.includes('play on lg'));
});

test('a Stop does not call off a later hand-off', async () => {
  const m = mac();
  await m.ctx.tvEpisode({ receiverId: 'lg', dir: 'next', go: true });
  for (const e of mainSends({ receiverId: 'lg' }).sent) m.event(e);
  await m.loaded();
  m.ctx.receiverAdvanceId = 'lg'; // Resume on the TV's own card, or the next episode later
  await m.loaded();
  assert.ok(m.calls.includes('play on lg'));
});

test('a Stop with no hand-off waiting leaves the window alone', () => {
  const m = mac();
  for (const e of mainSends({ receiverId: 'lg' }).sent) m.event(e);
  assert.equal(m.ctx.receiverAdvanceId, null);
  assert.deepEqual(m.calls, []);
});

test('the TV app quitting is still reported as closed, not as Stop', () => {
  assert.deepEqual(mainSends({ receiverId: 'lg', mediaId: 'm1', closed: true }).sent, [{ type: 'closed', receiverId: 'lg', mediaId: 'm1' }]);
});
