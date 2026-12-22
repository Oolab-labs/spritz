'use strict';
// A TV that remembers a Mac says which Mac it is waiting for (mockup up-to-par `wake`, approved 2026-12-22). It used to
// say "Can't find Spritz" and show an address field, as if it had never been set up, whenever the Mac was asleep.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tv, film, said } = require('./helpers/tv-page');

const MAC = '192.168.1.6';
// The whole page with a network the test controls: `up` decides whether the Mac answers a probe.
function start({ remembered = MAC, name = 'Living Room Mac', film: playing = false } = {}) {
  const t = tv();
  const net = { up: false };
  t.w.__net = net;
  if (remembered) t.w.localStorage.setItem(t.run('HOST_KEY'), remembered);
  if (name) t.w.localStorage.setItem(t.run('MAC_NAME_KEY'), name);
  t.run(`ownAddress=function(done){setTimeout(function(){done('192.168.1.50')},0)};
    probe=function(ip,ok,fail,ms){setTimeout(function(){ip==='${MAC}'&&__net.up?ok(ip,8090):fail()},__net.up?5:(ms||900))};`);
  if (playing) film(t);
  t.run('authed=false; macLinked=false; versionReady=true; versionWaiting=false; connect()');
  const text = (id) => t.el(id).textContent;
  // From the screen's own markers: the status screen is up when the search screen is not.
  const screen = () => (!t.el('findbox').hidden ? 'find' : t.el('statusbox').style.display === 'none' ? 'other' : 'status');
  const sweep = () => t.tick(20000);
  return { t, net, text, screen, sweep };
}
const quiet = (s) => { assert.equal(s.screen(), 'status'); assert.equal(s.text('hint'), 'Living Room Mac isn’t answering'); };

test('first it says which Mac it is reconnecting to, with no button', () => {
  const s = start(); s.t.tick(100);
  assert.equal(s.screen(), 'status');
  assert.equal(s.text('hint'), 'Reconnecting to Living Room Mac…');
  assert.equal(s.text('conn'), 'Looking on your network');
  assert.equal(s.t.el('quietactions').hidden, true);
  assert.equal(s.t.el('home').className, 'waiting');
});

test('when the search finds nothing it says that Mac is not answering, not "Can’t find Spritz"', () => {
  const s = start(); s.sweep(); quiet(s);
  assert.equal(s.t.el('lede').hidden, false);
  assert.match(s.text('lede'), /asleep or switched off, or Spritz may be closed/);
  assert.equal(s.text('conn'), 'Still looking for Living Room Mac…');
  assert.equal(s.t.el('quietactions').hidden, false);
  assert.equal(s.t.focus(), 'type-addr');
});

test('it stays there while it keeps searching, and does not take focus back', () => {
  const s = start(); s.sweep(); quiet(s);
  s.t.el('type-addr').blur();
  for (let i = 0; i < 60; i++) { s.t.tick(1000); quiet(s); assert.equal(s.text('conn'), 'Still looking for Living Room Mac…'); }
  assert.notEqual(s.t.focus(), 'type-addr');
});

test('it connects by itself when the Mac answers, and the words and button go', () => {
  const s = start(); s.sweep(); quiet(s);
  s.net.up = true; s.t.tick(20000);
  assert.notEqual(s.text('hint'), 'Living Room Mac isn’t answering');
  assert.equal(s.t.el('quietactions').hidden, true);
  s.t.run('authed=true; setConn(true,null)'); s.t.tick(3000);
  assert.equal(s.text('hint'), 'Ready to play');
  assert.equal(s.t.el('lede').hidden, true);
  assert.equal(s.t.el('eyebrow').hidden, false);
});

test('a Mac with no name is "your Mac"', () => {
  const s = start({ name: null }); s.t.tick(100);
  assert.equal(s.text('hint'), 'Reconnecting to your Mac…');
  s.sweep();
  assert.equal(s.text('hint'), 'Your Mac isn’t answering');
  assert.equal(s.text('conn'), 'Still looking for your Mac…');
});

test('a TV that remembers no Mac still gets the search screen', () => {
  const s = start({ remembered: null, name: null }); s.sweep();
  assert.equal(s.screen(), 'find');
});

test('Type an address opens the field, a failed search leaves it open, and Back returns', () => {
  const s = start(); s.sweep(); quiet(s);
  s.t.el('type-addr').click();
  assert.equal(s.screen(), 'find');
  assert.equal(s.t.focus(), 'addr');
  s.t.tick(60000);
  assert.equal(s.screen(), 'find');
  let closed = false; s.t.w.close = () => { closed = true; };
  s.t.press('BACK');
  assert.equal(closed, false, 'Back must not leave the app from here');
  quiet(s);
  assert.equal(s.t.focus(), 'type-addr');
  s.t.press('BACK');
  assert.equal(closed, true, 'Back on the screen itself leaves, as on every home screen');
});

test('Search again forgets the Mac, so the search screen stays', () => {
  const s = start(); s.sweep(); s.t.el('type-addr').click(); s.t.el('find-again').click(); s.sweep();
  assert.equal(s.screen(), 'find');
});

test('a Mac that goes away during a film never takes focus; when the film ends the screen says so', () => {
  const s = start({ film: true }); s.t.doc = null;
  const before = s.t.focus(); s.sweep();
  assert.equal(s.t.focus(), before);
  assert.equal(s.t.el('quietactions').hidden, true);
  assert.deepEqual(said(s.t), ['Living Room Mac disconnected', 'Playback continues']);
  s.t.run('stop()'); s.t.tick(500);
  quiet(s);
  assert.equal(s.t.el('quietactions').hidden, false);
});

test('a Mac that quits while its pairing code is up: the code goes', () => {
  const s = start(); s.t.run("showPairing('x','123-456')"); s.sweep();
  assert.equal(s.t.el('pairbox').style.display, 'none');
  quiet(s);
});

test('why a Mac refused this TV is not replaced', () => {
  const s = start(); s.t.run("refusalView=SpritzRefusal.view('revoked','Living Room Mac'); refusal=refusalView.h1; refusalOffersRepair=true");
  s.sweep();
  assert.equal(s.text('hint'), 'Living Room Mac removed this TV');
  assert.equal(s.t.el('quietactions').hidden, true);
});
