'use strict';

// Edge-case hunt 2026-12-22, bug 1, seen on the LG: a TV that dropped off the network mid-film and came straight
// back was listed for a moment as online and idle, before its greeting (which says what it holds) had been read.
// The Mac took that as "the TV let go of the film", handed it back, and the TV played on with nobody in control.
//
// The real service on a real socket, feeding the real syncReceiverPlayback out of renderer.js.

const { test } = require('node:test');
const assert = require('assert');
const { withMac, until, FILM } = require('./helpers/receiver-mac');

const saidEmpty = (lists) => lists.filter((t) => t.playback && t.playback.mediaId === null);

test('a TV that drops and returns still playing the film stays under the Mac\'s control', async () => {
  await withMac(async ({ svc, lists, mac, connect, casting }) => {
    await casting();
    await connect({ ...FILM, currentTime: 120, state: 'playing' });
    await until('the film to be listed', () => (svc.targets()[0].playback || {}).mediaId === 'm1');
    assert.equal(mac.ctx.released, 0, 'the Mac let go of a film the TV was still playing');
    assert.deepEqual(saidEmpty(lists), [], 'the TV was listed as holding nothing before it had said what it holds');
    assert.equal(mac.ctx.st.currentTime, 120, 'the Mac is following the TV again');
  });
});

test('a TV that returns without the film is sent it again, and the Mac keeps control while it loads', async () => {
  await withMac(async ({ svc, lists, mac, connect, casting }) => {
    await casting();
    const c = await connect(null);
    await until('the reload', () => c.msgs.some((m) => m.type === 'load'));
    assert.equal(mac.ctx.released, 0, 'the Mac let go of the film it was sending to the TV');
    assert.deepEqual(saidEmpty(lists), []);
    const p = svc.targets()[0].playback;
    assert.equal(p.mediaId, 'm1'); assert.equal(p.epoch, 'e1'); assert.equal(p.state, 'loading');
  });
});

test('a TV that lets go of the film after returning still hands it back', async () => {
  await withMac(async ({ mac, connect, casting }) => {
    await casting();
    const c = await connect({ ...FILM, currentTime: 120, state: 'playing' });
    c.report('state', { mediaId: null, state: 'idle' });
    await until('the hand-back', () => mac.ctx.released === 1);
  });
});

test('a TV that connects with nothing to play is listed as idle once it has said so', async () => {
  await withMac(async ({ lists, connect }) => {
    await connect(null);
    await until('an idle listing', () => lists.some((t) => t.playback && t.playback.state === 'idle'));
    assert.equal(lists[lists.length - 1].playback.mediaId, null);
  });
});
