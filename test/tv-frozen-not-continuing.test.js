'use strict';
// The Mac drops out during a film. The TV plays on from what it has stored and says so: "Your Mac disconnected, playback
// continues". Then that runs out and the picture freezes, and the line went on saying it. Now it says what the TV is
// waiting for, once the picture has really stopped, and goes back when it moves again.
// The whole TV page with its own reconnect loop; the test is the network and the player.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tv, film, said: box } = require('./helpers/tv-page');

const RUNS = 'Your Mac disconnected. Playback continues', WAITS = 'Waiting for your Mac. It may be asleep, or Spritz may be closed';

// A film playing on a TV that knows its Mac, and a Mac that answers or does not.
function start() {
  const t = tv(), net = t.w.__net = { up: true };
  t.w.localStorage.setItem(t.run('HOST_KEY'), 'mac-1');
  t.run(`ownAddress = function (done) { setTimeout(function () { done(null); }, 0); };
    probe = function (ip, ok, fail, ms) { setTimeout(function () { if (__net.up) ok(ip, 8090); else fail(); }, __net.up ? 5 : ms || 900); };
    authed = false; macLinked = false; versionReady = true; versionWaiting = false; connect();`);
  const line = () => (box(t) || []).join('. ');
  // Everything the line says while this much time passes, in order.
  const during = (ms) => { const said = [line()]; for (let at = 0; at < ms; at += 250) { t.tick(250); if (line() !== said.at(-1)) said.push(line()); } return said; };
  const back = () => { net.up = true; const said = during(20000); t.run('ws.onopen(); authed = true; setConn(true, null)'); return said; };
  const gone = () => { net.up = false; t.run('ws.onclose()'); };
  const dry = () => { t.v.readyState = 2; }, flows = () => { t.v.readyState = 4; };
  back(); film(t); t.tick(5000);
  return { t, line, during, back, gone, dry, flows };
}
// The same, with the Mac gone; and the film has run out.
function away() { const s = start(); s.gone(); s.t.tick(5000); assert.equal(s.line(), RUNS); return s; }
function frozen() { const s = away(); s.dry(); s.t.tick(5000); assert.equal(s.line(), WAITS, 'the picture is frozen'); return s; }

test('while the picture moves, playback continues', () => {
  assert.deepEqual(away().during(60000), [RUNS]);
});

test('once the film has run out it is waiting for the Mac, and stays so while the TV looks for the Mac', () => {
  const s = away(); s.dry();
  assert.deepEqual(s.during(4000), [RUNS, WAITS], 'the picture is frozen, and the line says playback continues');
  assert.deepEqual(s.during(90000), [WAITS]);
});

test('when the picture moves again, playback continues', () => {
  const s = frozen(); s.flows();
  assert.deepEqual(s.during(4000), [WAITS, RUNS]);
  assert.deepEqual(s.during(60000), [RUNS]);
});

test('when the Mac is back the line goes, and if it drops again over the same frozen picture it is right at once', () => {
  const s = frozen();
  assert.deepEqual(s.back(), [WAITS], 'until it is really back'); assert.deepEqual(s.during(10000), ['']);
  s.gone(); assert.deepEqual(s.during(10000), [WAITS]);
});

test('a hiccup of a second changes nothing, one way or the other', () => {
  const s = away();
  for (let i = 0; i < 5; i++) { s.dry(); assert.deepEqual(s.during(1250), [RUNS]); s.flows(); assert.deepEqual(s.during(1250), [RUNS]); }
  s.dry(); s.t.tick(5000);
  for (let i = 0; i < 5; i++) { s.flows(); assert.deepEqual(s.during(1250), [WAITS]); s.dry(); assert.deepEqual(s.during(1250), [WAITS]); }
});

test('a pause changes nothing: the film is there and goes on, or it is not', () => {
  const s = away(); s.t.press('PAUSE'); assert.equal(s.t.v.paused, true); assert.deepEqual(s.during(30000), [RUNS]);
  const f = frozen(); f.t.press('PAUSE'); assert.equal(f.t.v.paused, true); assert.deepEqual(f.during(30000), [WAITS]);
  f.flows(); f.t.press('PLAY'); assert.deepEqual(f.during(4000), [WAITS, RUNS]);
});

test('a film that has finished does not continue either', () => {
  const s = away(); s.t.v.ended = s.t.v.paused = true; s.t.v.L.ended.forEach((f) => f({}));
  assert.deepEqual(s.during(4000), [RUNS, WAITS]);
});

test('with the Mac there it says nothing, however long the film stalls', () => {
  const s = start(); s.dry(); assert.deepEqual(s.during(30000), ['']);
});

test('the line goes with the film, stopped or failed, and does not come back over the next screen', () => {
  const s = frozen(); s.t.run('stop()'); assert.deepEqual(s.during(30000), ['']);
  const f = away(); f.dry(); f.t.v.error = { code: 4 }; f.t.v.L.error.forEach((g) => g({})); assert.equal(f.t.el('fail').hidden, false);
  assert.deepEqual(f.during(30000), ['']);
});
