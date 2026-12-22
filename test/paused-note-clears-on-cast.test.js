'use strict';
// A cast ends and the Mac says where the film is paused. Cast again from there, the note stayed up: "Paused here at 8:20"
// over "Playing on …". The whole app runs (helpers/mac-app.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macApp } = require('./helpers/mac-app');

const up = (m, id) => !m.el(id).classList.contains('hidden');
const shown = (m) => ({ casting: up(m, 'casting-overlay') ? m.el('casting-overlay').querySelector('.cast-text').textContent : null, note: up(m, 'handback') ? m.el('handback-text').textContent : null, paused: m.run('st.paused') });
const googleCast = async (m, at) => { await m.device('Cast TV'); await m.castAnswers(); await m.castPlays(at); };

for (const [name, cast, casting] of [
  ['a Spritz TV', async (m, at) => { await m.spritz('Lounge'); await m.ready(); await m.plays('lounge', at); }, 'Playing on Lounge'],
  ['Google Cast', googleCast, 'Casting to Cast TV'],
  ['DLNA', async (m, at) => { await m.device('Dlna TV'); await m.dlnaAnswers(); await m.dlnaPlays(at); }, 'Casting to Dlna TV'],
  ['AirPlay', async (m, at) => { await m.airplayOn(); await m.airplayPlays(at); }, 'Playing on AirPlay']
]) {
  test('the note about the last cast goes when the next one begins, on ' + name, async (t) => {
    const m = await macApp(); t.after(m.end); await m.open(60); await googleCast(m, 500);
    await m.click(m.el('cast-stop')); await m.pass(1000); assert.equal(shown(m).note, 'Back on this Mac. Paused here at 8:20.');
    await cast(m, 510); await m.pass(5000); // the DLNA hint goes after a few seconds
    assert.deepEqual(shown(m), { casting, note: null, paused: false });
  });
}

test('the film went from a Spritz TV to Google Cast: an error about another TV later does not bring it back', async (t) => {
  const m = await macApp(); t.after(m.end); await m.open(60); await m.spritz('Lounge'); await m.ready(); await m.plays('lounge', 500); await googleCast(m, 510);
  await m.emit('dlna.onEvent', { type: 'error', message: 'No DLNA device selected.' });
  assert.deepEqual(shown(m), { casting: 'Casting to Cast TV', note: null, paused: false });
});
