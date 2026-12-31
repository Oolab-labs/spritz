'use strict';
// A TV that cannot decode a film opens it (TRANSITIONING) and gives up (STOPPED). Spritz took that for a Stop on the
// TV's remote and said nothing (a Samsung and every VP9 film, 2026-12-30). The whole app runs here.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macApp } = require('./helpers/mac-app');

async function sent() {
  const m = await macApp(), tv = { state: 'TRANSITIONING', at: 0 };
  Object.assign(m.dl, { transportState: (cb) => cb(tv.state), position: (cb) => cb({ cur: tv.at, dur: 3000 }) });
  await m.open(60); await m.device('Dlna TV'); await m.dlnaAnswers();
  const says = async (state, at = 0) => { Object.assign(tv, { state, at }); await m.pass(3000); };
  const words = () => (m.el('handback').classList.contains('hidden') ? '' : m.el('handback-text').textContent) + ' ' + (m.el('toast') ? m.el('toast').textContent : '');
  return { m, says, words };
}

// The TV's answer is the same whether it refused the film or somebody pressed Stop on its remote before the film had
// started: TRANSITIONING, then STOPPED. So the words say what is known (it did not start) and offer the way out for a
// TV that cannot play it, without telling a viewer who pressed Stop that their TV is at fault.
test('a film the TV opens and gives up on: says it did not start, what to try if the TV cannot play it, and has the film here at its place', async () => {
  const { m, says, words } = await sent(); await says('TRANSITIONING'); await says('STOPPED');
  assert.equal(m.main('castEngine'), 'mpv');
  assert.match(words(), /The TV didn’t start this film\. If it can’t play it, try another way of casting, such as Google Cast\./);
  assert.doesNotMatch(words(), /This TV can’t play this film/, 'not known: Stop on the TV before the film starts looks the same');
  assert.equal(m.film.file, '/Film.mkv'); assert.ok(Math.abs(m.film.at - 60) < 5, 'at ' + m.film.at);
  m.end();
});

test('a film that played and was stopped on the TV is still just stopped', async () => {
  const { m, says, words } = await sent(); await says('PLAYING', 65); await says('STOPPED');
  assert.equal(m.main('castEngine'), 'mpv'); assert.doesNotMatch(words(), /didn’t start|can’t play/);
  m.end();
});
