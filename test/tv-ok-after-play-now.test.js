'use strict';
// After Play now on Up next, or once its countdown had run out, OK reached the film behind the card: it had ended, and
// OK started it again while the next one was on its way. A held OK did that by itself (the LG repeats a held key), asked
// twice when a card crossed the answer, and paused the next film when it came.
// The whole TV page; the test is the Mac, the player and the remote.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tv, film } = require('./helpers/tv-page');

const CARD = { type: 'upnext', title: 'Show · S01E02', detail: 'Next in this folder', seconds: 8, left: 8, still: false };
const CLOSE = { type: 'upnext', close: true }; // the Mac is opening the next one
const asked = (t) => t.sent.filter(([type]) => type === 'upnext' || type === 'cancel').map(([type, f]) => f.choice || type);

function page(answers = true) {
  const t = tv(); t.run('macAnswers = ' + answers); film(t);
  t.did = []; for (const name of ['play', 'pause']) { const f = t.v[name]; t.v[name] = () => { t.did.push(name); return f(); }; }
  return t;
}
// A film that has ended, with the Mac's card over it. `answers`: a Mac that says what becomes of a request.
function upNext(answers, card = CARD) {
  const t = page(answers);
  t.v.ended = t.v.paused = true; t.v.L.ended.forEach((f) => f({}));
  t.msg(card); assert.equal(t.el('upnext').hidden, false); t.sent.length = 0;
  return t;
}
// A held key on the LG comes again after half a second, then 10 to 20 times a second, each like a press of its own.
function held(t, ms, key = 'OK') { for (let at = 0; at < ms; at += 75) { t.press(key); t.tick(75); } }
// A player that was emptied when the film ended opens it again first, and plays once it is there.
function playsAgain(t) { t.v.L.loadedmetadata.slice().forEach((f) => f({})); return t.did.join() === 'play'; }

test('OK held on Play now asks once, and reaches neither the finished film nor the next one', () => {
  for (const still of [false, true]) {
    const t = upNext(true, { ...CARD, still }); t.press('OK');
    t.msg({ ...CARD, still, left: 7 }); assert.equal(t.el('upnext').hidden, false, 'a card the Mac sent before it had the answer');
    t.tick(500); held(t, 900); assert.deepEqual(asked(t), ['play']);
    t.msg(CLOSE); held(t, 900); assert.deepEqual([asked(t), t.did], [['play'], []], 'the finished film started again');
    film(t, 'm2'); t.did.length = 0; held(t, 900); assert.deepEqual([t.did, t.v.paused], [[], false], 'the next film was paused');
    t.tick(1500); t.press('OK'); assert.deepEqual(t.did, ['pause'], 'let go, OK is the new film\'s');
  }
});

test('OK pressed again while the next film is on its way leaves the finished one alone', () => {
  for (const answers of [true, false]) {
    const t = upNext(answers), c = upNext(answers);
    t.press('OK'); c.msg(CLOSE); // the countdown ran out: the Mac goes on by itself
    for (let i = 0; i < 4; i++) for (const x of [t, c]) { x.tick(3000); x.press('OK'); }
    assert.deepEqual([asked(t), t.did, t.run('uiShown')], [['play'], [], false]);
    assert.deepEqual([asked(c), c.did, c.run('uiShown')], [[], [], false]);
  }
});

test('a key pressed while the next film is on its way, and still held when it comes, does not pause it', () => {
  for (const key of ['OK', 'PLAY', 'PLAYPAUSE']) {
    const t = upNext(true); t.msg(CLOSE); t.tick(1800); t.press(key); t.tick(500);
    film(t, 'm2'); t.did.length = 0; held(t, 900, key); assert.deepEqual([t.did, t.v.paused], [[], false], key);
  }
});

test('meanwhile OK still does what the screen says: a button of the film, and Cancel once the episode is slow', () => {
  const t = upNext(true); t.press('OK'); t.tick(2000);
  t.press('UP'); t.press('OK'); assert.equal(t.run('!!trackMenu'), true, 'the button with the focus');
  t.press('BACK'); t.press('BACK'); t.tick(14000); assert.equal(t.el('ep-acts').hidden, false);
  t.press('OK'); assert.deepEqual(asked(t), ['play', 'cancel']); assert.equal(t.run('media.id'), null);
});

test('after Cancel, or once the card has gone by itself, OK plays the finished film again, at once', () => {
  const ways = { 'OK on Cancel': (t) => { t.press('RIGHT'); t.press('OK'); }, Back: (t) => t.press('BACK'), 'a Mac gone quiet': (t) => t.tick(5000) };
  for (const answers of [true, false]) for (const [name, go] of Object.entries(ways)) {
    const t = upNext(answers); go(t); assert.equal(t.el('upnext').hidden, true); assert.deepEqual(t.did, []);
    t.press('OK'); assert.equal(playsAgain(t), true, name);
  }
});

test('once nothing is coming, OK plays the finished film again', () => {
  for (const answers of [true, false]) for (const go of [(t) => t.press('OK'), (t) => t.msg(CLOSE)]) {
    const t = upNext(answers); go(t); t.tick(61000);
    t.press('OK'); assert.equal(playsAgain(t), true);
  }
});

test('during a film OK plays and pauses as before, one press after the other', () => {
  const t = page(); for (let i = 0; i < 3; i++) { t.press('OK'); t.tick(200); }
  assert.deepEqual(t.did, ['pause', 'play', 'pause']);
});

// Seen on the LG 2026-12-22: OK pressed as the countdown ran out landed on the next film, already opening, and paused it
// before its first picture. The viewer had said "Play now".
test('OK a moment after the countdown ran out does not pause the next film', () => {
  for (const key of ['OK', 'PLAY', 'PLAYPAUSE']) for (const late of [0, 300, 900]) {
    const t = upNext(true); t.msg(CLOSE); t.tick(300); film(t, 'm2'); t.did.length = 0;
    t.tick(late); t.press(key); assert.deepEqual([t.did, t.v.paused], [[], false], `${key}, ${late} ms after the film came`);
    held(t, 900, key); assert.deepEqual([t.did, t.v.paused], [[], false], key + ' held');
    t.tick(2000); t.press('OK'); assert.deepEqual(t.did, ['pause'], 'later, OK pauses as ever');
  }
});

test('a film that nobody was counting down to can be paused at once', () => {
  const t = page(); film(t, 'm2'); t.did.length = 0; t.tick(300); t.press('OK'); assert.deepEqual(t.did, ['pause']);
});
