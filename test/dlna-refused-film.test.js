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

test('a film the TV opens and gives up on: says the TV cannot play it, and has the film here at its place', async () => {
  const { m, says, words } = await sent(); await says('TRANSITIONING'); await says('STOPPED');
  assert.equal(m.main('castEngine'), 'mpv'); assert.match(words(), /can’t play this film/);
  assert.equal(m.film.file, '/Film.mkv'); assert.ok(Math.abs(m.film.at - 60) < 5, 'at ' + m.film.at);
  m.end();
});

test('a film that played and was stopped on the TV is still just stopped', async () => {
  const { m, says, words } = await sent(); await says('PLAYING', 65); await says('STOPPED');
  assert.equal(m.main('castEngine'), 'mpv'); assert.doesNotMatch(words(), /can’t play this film/);
  m.end();
});
