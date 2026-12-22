'use strict';
// A Spritz TV went off the network in the middle of a film, so the Mac switched its scrubber off: that TV can't be sought.
// The film came back to the Mac and the scrubber stayed off, until another film was opened. The whole app runs
// (helpers/mac-app.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macApp } = require('./helpers/mac-app');

const shown = (m) => ({ engine: m.run('engine'), scrubber: !m.el('seek').disabled });
const network = async (m, up) => { m.tvs.den.offline = !up; m.svc.emit('targets', m.svc.targets()); await m.settle(); };
async function onTheTv(t) {
  const m = await macApp(); t.after(m.end); await m.open(60); await m.spritz('Den'); await m.ready(); await m.plays('den', 500);
  return m;
}

for (const [name, back] of [
  ['the TV stayed away, and the Mac took it back', (m) => m.empties('den', { closed: true, lost: true })],
  ['Stop Casting was pressed', (m) => m.click(m.el('cast-stop'))],
  ['another TV was picked, which could not take it', async (m) => { m.refuse('lounge'); await m.spritz('Lounge'); await m.ready(); }]
]) {
  test('the film is back from a TV that went off the network, and the scrubber works: ' + name, async (t) => {
    const m = await onTheTv(t); await network(m, false);
    assert.deepEqual(shown(m), { engine: 'receiver', scrubber: false });
    await back(m); await m.settle();
    assert.deepEqual(shown(m), { engine: 'mpv', scrubber: true });
  });
}

test('the TV is on the network again: the scrubber works for the film there', async (t) => {
  const m = await onTheTv(t); await network(m, false); await network(m, true);
  assert.deepEqual(shown(m), { engine: 'receiver', scrubber: true });
});
