'use strict';

// The Mac falls silent mid-film, the film on the TV runs dry, and the TV waits on its "isn't answering" card (#355).
// When the Mac came back it sent the film again from the last place it had HEARD, which is where the TV was when the
// Mac went quiet: up to about 25 s before where the picture actually stopped (11 s on the LG, 2026-12-30). And a Mac
// that no longer wanted the film there (Stop or Return to Mac pressed meanwhile) said nothing, so the TV sat on its
// card for ten seconds and then showed "Spritz stopped … Play it again from Spritz".
//
// Now the TV's greeting says what it is waiting for and where the picture stopped (`lost`). A Mac that still wants that
// film there sends it from that place, if the place is one the TV could have reached: not before the last place heard,
// and not more than two minutes past it. A Mac that wants nothing there sends Stop, and the TV goes home.
//
// The real TV page (helpers/tv-page.js), and the real receiver service on a real socket (helpers/receiver-mac.js).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const proto = require('../src/main/receiver-protocol');
const { withMac, until, FILM } = require('./helpers/receiver-mac');
const { tv, film, said } = require('./helpers/tv-page');

const settle = () => new Promise((r) => setTimeout(r, 150));
const loadsOf = (c) => c.msgs.filter((m) => m.type === 'load');
const playerFails = (t) => { t.v.error = { code: 4, message: 'MEDIA_ELEMENT_ERROR: Format error' }; (t.v.L.error || []).slice().forEach((f) => f({})); };
// A film plays to `at`, the Mac says `alive` and then nothing, and the film runs dry.
function waiting(at = 133) {
  const t = tv(); film(t);
  t.msg({ type: 'alive' }); t.tick(16000);
  t.v.currentTime = at;
  playerFails(t);
  return t;
}
// What the real page says when it greets a Mac.
const greeting = (t) => {
  t.sent.length = 0;
  t.msg({ type: 'hello', sid: 's', nonce: 'n' });
  return JSON.parse(JSON.stringify(t.sent.find(([type]) => type === 'hello')[1]));
};

test('a TV waiting for its Mac says in its greeting which film it lost and where the picture stopped', () => {
  const g = greeting(waiting(133));
  assert.equal(g.playing, null, 'it holds nothing, and says so');
  assert.deepEqual(g.lost, { mediaId: 'm1', at: 133 });
  assert.equal(proto.parse(proto.serialize({ v: 1, type: 'hello', sid: 's', t: 1, ...g })).ok, true);
});

test('a TV that is not waiting says nothing of the kind: playing, home, or stopped on the card', () => {
  const idle = tv();
  assert.equal(greeting(idle).lost || null, null);
  const playing = tv(); film(playing);
  assert.equal(greeting(playing).lost || null, null);
  const stopped = waiting(); stopped.el('wait-stop').click();
  const g = greeting(stopped);
  assert.equal(g.lost || null, null);
  assert.equal(g.stopped.mediaId, 'm1', 'it says the Stop instead');
});

test('the Mac sends the film again from where the picture stopped, not from the last place it heard', async () => {
  await withMac(async ({ connect, casting, mac }) => {
    await casting(120);
    const c = await connect(null, { lost: greeting(waiting(133)).lost });
    await until('the film being sent again', () => loadsOf(c).length === 1);
    assert.equal(loadsOf(c)[0].startSec, 133);
    assert.equal(mac.ctx.released, 0, 'and the Mac still has the film on that TV');
  });
});

test('a place the TV could not have reached is not believed: the last place heard is used', async () => {
  for (const at of [0, 5, 119, 241, 4000]) {
    await withMac(async ({ connect, casting }) => {
      await casting(120);
      const c = await connect(null, { lost: { mediaId: FILM.mediaId, at } });
      await until('the film being sent again', () => loadsOf(c).length === 1);
      assert.equal(loadsOf(c)[0].startSec, 120, 'lost at ' + at);
    });
  }
});

test('the edges of what is believed: the last place heard itself, and two minutes past it', async () => {
  for (const at of [120, 240]) {
    await withMac(async ({ connect, casting }) => {
      await casting(120);
      const c = await connect(null, { lost: { mediaId: FILM.mediaId, at } });
      await until('the film being sent again', () => loadsOf(c).length === 1);
      assert.equal(loadsOf(c)[0].startSec, at);
    });
  }
});

test('another film named: the film the Mac wants is sent from its own place', async () => {
  await withMac(async ({ connect, casting }) => {
    await casting(120);
    const c = await connect(null, { lost: { mediaId: 'other', at: 133 } });
    await until('the film being sent again', () => loadsOf(c).length === 1);
    assert.deepEqual([loadsOf(c)[0].mediaId, loadsOf(c)[0].startSec], [FILM.mediaId, 120]);
  });
});

test('the Mac wants nothing on that TV any more: it says Stop, so the TV leaves its card', async () => {
  await withMac(async ({ svc, connect, casting }) => {
    await casting(120);
    assert.equal(svc.command('lg-1', 'stop').away, true, 'Stop pressed on the Mac while the TV was away');
    const c = await connect(null, { lost: { mediaId: FILM.mediaId, at: 133 } });
    await until('the Stop', () => c.msgs.some((m) => m.type === 'stop'));
    await settle();
    assert.equal(loadsOf(c).length, 0);
  });
});

test('a TV that lost nothing is not told to stop, and an older TV app is sent the film from the last place heard', async () => {
  await withMac(async ({ svc, connect, casting }) => {
    await casting(120);
    const c = await connect(null);
    await until('the film being sent again', () => loadsOf(c).length === 1);
    assert.equal(loadsOf(c)[0].startSec, 120);
    c.drop(); await until('the drop', () => svc.targets()[0].status === 'offline');
    svc.command('lg-1', 'stop');
    const idle = await connect(null); await settle();
    assert.equal(idle.msgs.some((m) => m.type === 'stop'), false, 'a TV at home has nothing to stop');
  });
});

test('Stop from the Mac takes the waiting TV home, with no failure screen', () => {
  const t = waiting();
  t.run('authed = true; setConn(true)'); // the Mac is back and has proved itself
  t.msg({ type: 'stop' });
  assert.deepEqual([said(t), t.el('home').style.display, t.el('fail').hidden], [null, 'flex', true]);
  t.tick(30000);
  assert.equal(t.el('fail').hidden, true, 'and none follows');
});

test('a greeting with a malformed `lost` is refused', () => {
  const ok = (lost) => proto.parse(proto.serialize({ ...proto.helloFrom('s', { receiverId: 'lg-1' }), lost })).ok;
  for (const good of [null, { mediaId: 'm1', at: 0 }, { mediaId: 'm1', at: 133.5 }]) assert.equal(ok(good), true, JSON.stringify(good));
  for (const bad of ['m1', [], {}, { mediaId: 1, at: 0 }, { mediaId: 'm1' }, { mediaId: 'm1', at: -1 }, { mediaId: 'm1', at: '5' }, { mediaId: '', at: 5 }, { mediaId: 'x'.repeat(600), at: 5 }]) assert.equal(ok(bad), false, JSON.stringify(bad));
});

// The whole TV page and the whole Mac (helpers/tv-with-mac.js): its window, main.js's own code and the service.
test('the pair: Return to Mac pressed while the TV waits on its card, and the TV goes home when the Mac is back', async (t0) => {
  const { pair } = require('./helpers/tv-with-mac');
  const h = await pair(t0), fire = (ev) => h.tv.v.L[ev].slice().forEach((f) => f({}));
  h.mac.run('routeSource("/films/Film.mkv")'); await h.opened();
  h.mac.run('playOnReceiver(receiverTargets[0])'); await h.pass(200); await h.ready();
  fire('loadedmetadata'); fire('playing'); await h.pass(2000);
  assert.equal(h.started.length, 1, 'the film plays on the TV');
  h.tv.msg({ type: 'alive' });
  await h.drop(false); await h.pass(16000); // the line carries nothing, and the TV gives the Mac up
  Object.assign(h.tv.v, { currentTime: 40 }); playerFails(h.tv);
  assert.match(said(h.tv)[0], /isn\u2019t answering$/, 'the TV waits on its card');
  h.macNotices(); await h.pass(500);
  h.mac.run('leaveReceiver(true)'); await h.pass(500); // Return to Mac
  h.told.splice(0);
  await h.back(); await h.pass(1000);
  assert.ok(h.told.some((m) => m.type === 'stop'), 'the Mac says Stop');
  assert.deepEqual([said(h.tv), h.tvHome(), h.tv.el('fail').hidden], [null, true, true], 'home, and no "Spritz stopped"');
  assert.equal(h.started.length, 1, 'and the film is not sent again');
});
