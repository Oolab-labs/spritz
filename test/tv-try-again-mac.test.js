'use strict';

// "Try again" on the TV's "Can't play" screen, the Mac's half (step 4 of the TV app plan, second half, part B).
//
//   The TV could only ask as Resume does: by the id of a film in the list it was offered, or, with no id, for the first
//   film of that list. After a failure neither is safe. A film started from the Mac is not in the list the TV last saw,
//   and a film that failed in its first seconds has no place worth offering, so it never gets into a list at all:
//   "the first film of the list" is then a DIFFERENT film.
//   So the TV says `again`, and the Mac answers for the film it last sent that TV (it notes that as it sends), at its
//   saved place, whatever list the TV last saw.
//   The Mac says it knows the word (`again: true` beside `answers: true`), so the TV shows the button only then.
//
// The real protocol; main.js's handler run as written with a real store and a real folder (helpers/tv-offers.js); the
// real service on a real socket with a scripted TV (helpers/receiver-mac.js).

const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const proto = require('../src/main/receiver-protocol');
const { mac } = require('./helpers/tv-offers');
const { withMac } = require('./helpers/receiver-mac');

const asked = (m) => m.did.events.map((e) => [path.basename(e[0]), e[2]]);

test('the word travels: `again` is a carryon the Mac accepts, and another word is not', () => {
  const ok = proto.parse(proto.serialize(proto.carryon('s1', { from: 'again' })));
  assert.equal(ok.ok, true, ok.why);
  assert.equal(ok.msg.from, 'again');
  const raw = JSON.parse(proto.serialize(proto.carryon('s1', { from: 'again' })));
  assert.equal(proto.parse(JSON.stringify(Object.assign({}, raw, { from: 'anything' }))).ok, false);
});

test('the Mac says it knows the word, in both messages where it says it answers requests', () => {
  for (const m of [proto.authOk('s1', { receiverId: 'lg-1', proof: 'a'.repeat(64) }), proto.pairAccepted('s1', { receiverId: 'lg-1', token: 't' })]) {
    assert.equal(m.answers, true, m.type);
    assert.equal(m.again, true, m.type + ': a TV shows Try again only to a Mac that says this');
    assert.equal(proto.parse(proto.serialize(m)).ok, true, m.type + ' is still a message the TV side accepts');
  }
});

test('`again` is the film this TV last had, not the first of the list it last saw', async (t) => {
  const m = mac(t);
  m.played(m.file('Older.mkv')); await m.offer();                    // the list on the TV: Older
  m.played(m.file('Failed.mkv'), { pos: 0, dur: 0 });                // then a film sent from the Mac, which failed at once
  await m.ask({ from: 'again' });
  assert.deepEqual(asked(m), [['Failed.mkv', true]], 'that film, at its saved place');
  await m.ask({ from: 'resume' });
  assert.equal(asked(m)[1][0], 'Older.mkv', 'asked as Resume asks, the Mac names the first film of the old list: the reason for the new word');
});

test('`again` for a film that has left the Mac, or with nothing ever sent, is refused in words the TV has', async (t) => {
  const m = mac(t);
  await m.ask({ from: 'again', req: 7 });
  assert.deepEqual([asked(m), m.did.answers], [[], [['refused', 'changed', 7]]], 'nothing was ever sent to this TV');
  m.played(m.file('Failed.mkv')); fs.unlinkSync(path.join(m.films, 'Failed.mkv'));
  await m.ask({ from: 'again', req: 8 });
  assert.deepEqual([asked(m), m.did.answers[1]], [[], ['refused', 'gone', 8]]);
});

test('the real service hands the word on', async () => {
  await withMac(async ({ svc, connect }) => {
    const c = await connect(null);
    const heard = new Promise((r) => svc.once('carryon', r));
    c.report('carryon', { from: 'again' });
    const e = await Promise.race([heard, new Promise((r) => setTimeout(r, 1500, null))]);
    assert.ok(e, 'the service passes it to the app (it dropped words it did not know)');
    assert.deepEqual([e.receiverId, e.from, 'id' in e], ['lg-1', 'again', false]);
  });
});
