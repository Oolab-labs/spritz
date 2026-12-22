'use strict';
// The remote's Play and Play/Pause keys did nothing on "You stopped here" and on Up next: only OK answered. Now they do
// what the main button there does. One press is one request: the LG repeats a held key, and once the card has gone the
// rest would reach the film behind it.
// The whole TV page; the test is the Mac, the player and the remote.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tv, film } = require('./helpers/tv-page');

const KEYS = ['PLAY', 'PLAYPAUSE'];
const EPISODES = { show: 'Show', season: 'S01', now: 0, items: [{ label: 'E1', n: 1 }, { label: 'E2', n: 2 }] };
const OFFER = { type: 'lastwatched', title: 'Show · S01E01', positionSec: 600, durationSec: 3000, at: 1000, episodes: EPISODES };
const NEXT = { type: 'lastwatched', kind: 'next', title: 'Show · S01E02', finished: 'S01E01', at: 1000 };
const CARD = { type: 'upnext', title: 'Show · S01E02', detail: 'Next in this folder', seconds: 8, left: 8, still: false };

const asked = (t) => t.sent.filter(([type]) => type === 'carryon' || type === 'upnext').map(([type, f]) => type + ' ' + (f.from || f.choice));
// `answers`: a Mac that says what becomes of a request; an older one does not.
function page(answers) {
  const t = tv(); t.run('macAnswers = ' + answers);
  // Whether a home button can be seen depends on the boxes it is in, as nested in index.html.
  for (const [id, box] of [['carry-resume', 'carry-btns'], ['carry-btns', 'carry'], ['carry', 'statusbox'], ['statusbox', 'home']]) t.el(id).parentNode = t.el(box);
  t.did = []; for (const name of ['play', 'pause']) { const f = t.v[name]; t.v[name] = () => { t.did.push(name); return f(); }; }
  return t;
}
function home(answers = true, offer = OFFER) {
  const t = page(answers); t.msg(offer); t.sent.length = 0;
  assert.equal(t.el('carry').hidden, false); assert.equal(t.focus(), 'carry-resume');
  return t;
}
// A film that has ended, with the Mac's card over it.
function upNext(answers = true, card = CARD) {
  const t = page(answers); film(t);
  t.v.ended = t.v.paused = true; t.v.L.ended.forEach((f) => f({}));
  t.msg(card); assert.equal(t.el('upnext').hidden, false); t.sent.length = t.did.length = 0;
  return t;
}
// A held key on the LG comes again after half a second, then 10 to 20 times a second, each like a press of its own.
function press(t, key) { t.press(key); t.tick(500); }
function held(t, key, ms) { for (let at = 0; at < ms; at += 75) { t.press(key); t.tick(75); } }

for (const key of KEYS) {
  test(key + ' on "You stopped here" does what Resume does, whichever button has the focus', () => {
    for (const answers of [true, false]) for (const focus of ['carry-resume', 'carry-start', 'carry-eps']) {
      const t = home(answers); t.el(focus).focus(); t.press(key);
      assert.deepEqual(asked(t), ['carryon resume'], focus);
      assert.equal(answers ? t.el('carry-lead-t').textContent : t.el('carry-resume').textContent, answers ? 'Opening on your Mac…' : 'Starting…');
    }
  });

  test(key + ' on the same card with the next episode does what Play on it does', () => {
    const t = home(true, NEXT); assert.equal(t.el('carry-resume').textContent, 'Play');
    t.press(key); assert.deepEqual(asked(t), ['carryon resume']);
  });

  test(key + ' on Up next does what the main button does, whichever has the focus', () => {
    for (const answers of [true, false]) for (const still of [false, true]) for (const move of [null, 'RIGHT']) {
      const t = upNext(answers, { ...CARD, still }); assert.match(t.el('upnext-go').textContent, still ? /^Keep watching$/ : /^Play now/);
      if (move) { t.press(move); assert.equal(t.focus(), 'upnext-cancel'); }
      t.press(key); assert.deepEqual(asked(t), ['upnext play']); assert.equal(t.el('upnext').hidden, true);
    }
  });

  test(key + ' held on "You stopped here" asks once, and does not pause the film when it comes', () => {
    const t = home(false); press(t, key); held(t, key, 900);
    t.msg(OFFER); assert.equal(t.el('carry-resume').textContent, 'Resume', 'an older Mac that is busy sends its offer again');
    held(t, key, 900); assert.deepEqual(asked(t), ['carryon resume']);
    film(t, 'm2'); t.did.length = 0; held(t, key, 900); assert.deepEqual([t.did, t.v.paused], [[], false]);
  });

  test(key + ' held on Up next asks once, and reaches neither the finished film nor the next one', () => {
    const t = upNext(); t.press(key);
    t.msg({ ...CARD, left: 7 }); assert.equal(t.el('upnext').hidden, false, 'a card the Mac sent before it had the answer');
    t.tick(500); held(t, key, 900); assert.deepEqual(asked(t), ['upnext play']);
    t.msg({ type: 'upnext', close: true }); held(t, key, 900);
    assert.deepEqual([asked(t), t.did], [['upnext play'], []]);
    film(t, 'm2'); t.did.length = 0; held(t, key, 900); assert.deepEqual([t.did, t.v.paused], [[], false]);
    t.tick(1500); t.press(key); assert.deepEqual(t.did, [key === 'PLAY' ? 'play' : 'pause'], 'let go, the key is the new film\'s');
  });

  test(key + ' pressed again while it is being opened changes nothing', () => {
    for (const answers of [true, false]) {
      const h = home(answers), u = upNext(answers);
      for (let i = 0; i < 5; i++) { h.press(key); h.tick(3000); u.press(key); u.tick(3000); }
      assert.deepEqual(asked(h), ['carryon resume']);
      assert.deepEqual([asked(u), u.did, u.run('uiShown')], [['upnext play'], [], false], 'the finished film started again');
    }
    const c = upNext(); c.msg({ type: 'upnext', close: true }); // the countdown ran out: the Mac opens the next one by itself
    c.tick(3000); c.press(key); assert.deepEqual([asked(c), c.did], [[], []]);
  });

  test(key + ' asks again, or plays the finished film again, once nothing is coming', () => {
    const b = home(false); press(b, key); held(b, key, 900); b.msg(OFFER); b.tick(1500); b.press(key);
    assert.deepEqual(asked(b), ['carryon resume', 'carryon resume'], 'let go and pressed again after a busy Mac');
    const h = home(false); h.press(key); h.tick(61000); assert.match(h.el('carry-when').textContent, /didn.t start it/);
    h.press(key); assert.deepEqual(asked(h), ['carryon resume', 'carryon resume']);
    const u = upNext(false); u.press(key); u.tick(61000); u.press(key);
    u.v.L.loadedmetadata.slice().forEach((f) => f({})); // a player that was emptied at the end opens the film again first
    assert.deepEqual(u.did, ['play']);
  });

  test(key + ' changes nothing on any other home screen', () => {
    const screens = {
      'ready, with nothing to offer': () => page(true),
      'the Mac out of reach': () => { const t = home(); t.run('setConn(false, null)'); return t; },
      'a pairing code': () => { const t = home(); t.run("showPairing(null, '1234')"); return t; },
      'the address field': () => { const t = home(); t.run("showFind('')"); return t; },
      'the Episodes list': () => { const t = home(); t.el('carry-eps').click(); assert.equal(t.el('eplist').hidden, false); return t; },
      'the film gone from the Mac': () => { const t = home(); t.press('OK'); t.el('carry-resume').click(); t.sent.length = 0; t.msg({ type: 'lastwatched', gone: 'x' }); assert.equal(t.el('carry-when').textContent, 'No longer on your Mac'); return t; },
      'a request the Mac refused': () => { const t = home(); t.el('carry-resume').click(); const [, f] = t.sent.at(-1); t.msg({ type: 'answer', request: 'carryon', req: f.req, state: 'refused', reason: 'busy' }); assert.equal(t.el('carry-again').hidden, false); t.sent.length = 0; return t; },
      'a film that failed, with the card behind it': () => { const t = page(true); film(t); t.v.error = { code: 4 }; t.v.L.error.forEach((f) => f({})); t.el('home').style.display = 'none'; t.msg(OFFER); assert.equal(t.el('fail').hidden, false); t.sent.length = 0; return t; }
    };
    for (const [name, make] of Object.entries(screens)) {
      const t = make(), seen = () => JSON.stringify(['carry', 'eplist', 'findbox', 'statusbox', 'pairbox', 'fail', 'carry-lead', 'carry-resume'].map((id) => [id, t.el(id).hidden, t.el(id).style.display, t.el(id).textContent]).concat(t.focus()));
      const before = seen(); t.did.length = 0; t.press(key); assert.deepEqual([asked(t), t.did, seen()], [[], [], before], name);
    }
  });
}

test('Pause and Stop do what they did: nothing on either card, and what they say while the next film is on its way', () => {
  for (const key of ['PAUSE', 'STOP']) for (const [t, card] of [[home(), 'carry'], [upNext(), 'upnext']]) {
    t.press(key); assert.deepEqual([asked(t), t.did, t.el(card).hidden], [[], [], false], key);
  }
  const t = upNext(); t.press('PLAY'); t.press('PAUSE'); assert.deepEqual(t.did, ['pause']);
  t.press('STOP'); assert.equal(t.run('media.id'), null); assert.equal(t.el('home').style.display, 'flex');
});

test('during a film the keys play and pause as before, one press after the other', () => {
  const t = page(true); film(t); t.did.length = 0;
  t.press('PLAYPAUSE'); t.tick(200); t.press('PLAYPAUSE'); t.tick(200); t.press('PAUSE'); t.tick(200); t.press('PLAY');
  assert.deepEqual(t.did, ['pause', 'play', 'pause', 'play']);
});
