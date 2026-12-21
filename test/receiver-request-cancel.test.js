'use strict';
// Request numbers and Cancel on the Mac (approved 2026-12-21): the TV numbers what it asks, the Mac's answers carry the
// number back, and Cancel on the TV stops the opening here instead of leaving it to finish and appear on the TV.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const proto = require('../src/main/receiver-protocol');
const TvRequest = require('../src/renderer/tv-request');
const { mac, settle, FILM } = require('./helpers/renderer-mac');
const SAVED = { pos: 466, dur: 1540 };
const ask = (m, req) => m.vars.carryOnFromTv({ receiverId: 'lg', key: FILM, title: 'F', resume: true, req });

test('protocol: the number travels both ways, Cancel needs one, and the Mac says it answers', () => {
  const ok = (m) => proto.parse(proto.serialize(m)).ok;
  assert.equal(ok(proto.answer('s', { request: 'carryon', state: 'working', stage: 'opening', req: 7 })), true);
  assert.equal(proto.answer('s', { request: 'carryon', state: 'working', stage: 'opening', req: 7 }).req, 7);
  assert.equal(ok(proto.cancel('s', { req: 7 })), true);
  for (const req of [undefined, -1, 1.5, '7', 1e12]) assert.equal(ok(proto.cancel('s', { req })), false, String(req));
  assert.equal(ok(Object.assign(proto.carryon('s', { from: 'resume' }), { req: 'x' })), false);
  assert.equal(proto.authOk('s', { receiverId: 'lg' }).answers, true);
});

test('answers carry the number of the request they are about', async () => {
  const m = mac(SAVED); ask(m, 41); m.loaded(); await settle();
  assert.deepEqual(m.answers.map((a) => a.req), [41, 41]);
  const f = mac(SAVED); ask(f, 42); f.vars.dispatch({ type: 'end-file', reason: 4 }); await settle();
  assert.equal(f.answers.pop().req, 42);
});

test('Cancel while the film is opening stops it here; it never reaches the TV and nothing more is said', async () => {
  const m = mac(SAVED); ask(m, 5); const said = m.answers.length;
  m.vars.tvCancel({ receiverId: 'lg', req: 5 });
  assert.equal(m.vars.filmOpening, false);
  m.loaded(); await settle();
  assert.deepEqual(m.plays, []);
  assert.equal(m.answers.length, said);
  assert.deepEqual(m.commands.filter((c) => c[1] === 'stop'), [], 'the TV holds nothing yet: a stop could cross with its next request');
});

test('Cancel while the stream is being prepared drops it before it is sent', async () => {
  const m = mac(SAVED); let ready;
  m.vars.receiverSubLang = () => new Promise((r) => { ready = r; });
  ask(m, 5); m.loaded(); await settle();
  assert.equal(m.answers[m.answers.length - 1].stage, 'preparing');
  m.vars.tvCancel({ receiverId: 'lg', req: 5 }); ready(); await settle();
  assert.deepEqual(m.plays, []);
  assert.ok(m.commands.some((c) => c[0] === 'lg' && c[1] === 'stop'));
});

test('a Cancel that crossed with the film being sent takes the film back', async () => {
  const m = mac(SAVED); ask(m, 5); m.loaded(); await settle();
  assert.equal(m.plays.length, 1);
  m.vars.tvCancel({ receiverId: 'lg', req: 5 });
  assert.ok(m.commands.some((c) => c[0] === 'lg' && c[1] === 'stop'));
});

test('Cancel of an older request, or from another TV, touches nothing', async () => {
  const m = mac(SAVED); ask(m, 5); ask(m, 6);
  m.vars.tvCancel({ receiverId: 'lg', req: 5 }); m.vars.tvCancel({ receiverId: 'other', req: 6 });
  assert.equal(m.vars.filmOpening, true);
  assert.deepEqual(m.commands.filter((c) => c[1] === 'stop'), []);
});

test('the Mac keeps saying it is working until the request ends, so the TV can tell slow from gone', () => {
  const said = []; let beat = null;
  const r = TvRequest.create((id, a) => said.push(a), { every: (f) => { beat = f; return 1; }, clear: () => { beat = null; } });
  r.begin('lg', 'carryon', 3); beat(); beat();
  assert.deepEqual(said.map((a) => [a.state, a.stage, a.req]), [['working', 'opening', 3], ['working', 'opening', 3], ['working', 'opening', 3]]);
  r.preparing('lg'); beat();
  assert.equal(said.pop().stage, 'preparing');
  r.done(); assert.equal(beat, null);
  r.begin('lg', 'carryon', 4); r.end('open'); assert.equal(beat, null);
});
