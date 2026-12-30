'use strict';

// A TV that is switched off at the wall, or drops off the Wi-Fi, says no goodbye: its socket stays "open" on the Mac.
// The Mac pinged it every 10 s and gave it up after 30 s of silence, looked at every 10 s: so it took 30 to 40 s to
// notice, and for that long the Mac's window went on saying "Playing on <TV>" (assessment 2026-12-30). The TV gives
// a silent Mac up after 15 s (#351); the Mac now does the same for a silent TV: a ping every 5 s, given up after 15 s
// with none answered, looked at every second.
//
// The real receiver service on a real socket (helpers/receiver-mac.js). Its scripted TV never answers a ping, which is
// exactly a TV that has gone. Only the Mac's clock and its repeating timers are the test's.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { withMac, until, FILM } = require('./helpers/receiver-mac');

const io = () => new Promise((r) => setTimeout(r, 30)); // real time, for the socket
const status = (svc) => svc.targets()[0].status;
// The Mac's clock moves on, a second at a time as a real one does.
const pass = (t, seconds) => { for (let i = 0; i < seconds; i++) t.mock.timers.tick(1000); };

test('a TV that falls silent is given up after 15 s, not 30 to 40', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.UTC(2026, 11, 30) });
  await withMac(async ({ svc, connect }) => {
    await connect(null);
    assert.equal(status(svc), 'online');
    pass(t, 14); await io();
    assert.equal(status(svc), 'online', '14 s of silence is not yet enough');
    pass(t, 2);
    await until('the Mac to give it up', () => status(svc) === 'offline');
  });
});

test('a TV that says anything at all in that time is kept, however long it goes on', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.UTC(2026, 11, 30) });
  await withMac(async ({ svc, connect }) => {
    const c = await connect(null);
    for (let i = 0; i < 10; i++) { // 2 minutes, a word every 12 s
      pass(t, 12);
      c.report('state', { ...FILM, state: 'idle' }); await io();
      assert.equal(status(svc), 'online', 'after ' + (i + 1) * 12 + ' s');
    }
  });
});

test('it is pinged every 5 s, so one lost answer is not the end of it', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.UTC(2026, 11, 30) });
  await withMac(async ({ connect }) => {
    const c = await connect(null);
    pass(t, 14); await io();
    assert.equal(c.pings(), 2, 'at 5 s and at 10 s');
  });
});
