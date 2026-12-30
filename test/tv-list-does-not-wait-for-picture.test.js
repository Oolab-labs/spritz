'use strict';

// The TV's home list ("You stopped here", and the films played on that TV) waited for the first film's picture.
//
// The picture is one frame cut out of the film by ffmpeg, which takes a quarter of a second for most films, over a second
// for a 4K one, and up to 8 s on a slow disk. The list was held back until it was done. A TV waits 3 s after a film stops
// before it says "Ready to play", and the Mac only starts on the list 1.5 s into that: a picture that took longer than
// the rest showed "Ready to play" first and the film a moment later.
//
// Now the list waits a moment for a picture that is already made (so a TV app that only knows the picture inside the list
// still gets it), and otherwise goes without. The first film's picture then follows the way the others' always did
// (`lastframe`).
//
// The real receiver-continue.js, with stand-ins for the store and for the picture maker.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create } = require('../src/main/receiver-continue');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const within = (ms, p) => Promise.race([p.then((value) => ({ value })), wait(ms).then(() => ({ late: true }))]);

// Two films played on one TV, "One" last. `pictures`: file -> how long its picture takes (ms), or 'never'.
function listMaker(pictures, pictureWaitMs) {
  const played = [{ key: '/films/One.mkv', title: 'One', at: 2 }, { key: '/films/Two.mkv', title: 'Two', at: 1 }];
  const made = new Map(); // one picture per film, however often it is asked for: the real maker keeps them (carry-frame.js)
  const asked = [];
  const picture = ({ file }) => {
    asked.push(file);
    if (!made.has(file)) made.set(file, pictures[file] === 'never' ? new Promise(() => {}) : wait(pictures[file]).then(() => 'picture of ' + file));
    return made.get(file);
  };
  const maker = create({
    store: { list: () => played, get: () => played[0], remove() {} },
    choose: async (e) => ({ key: e.key, offer: { title: e.title }, still: { file: e.key, sec: 10 } }),
    episodes: async () => null, picture, over: () => false, gone: async () => null,
    ...(pictureWaitMs === undefined ? {} : { pictureWaitMs }),
  });
  return { maker, asked };
}

test('the list goes to the TV without waiting for a picture that is not made yet', async () => {
  const { maker } = listMaker({ '/films/One.mkv': 'never', '/films/Two.mkv': 'never' });
  const began = Date.now(), got = await within(1500, maker.offer('tv', true));
  assert.ok(!got.late, 'the list was still waiting for the picture after 1.5 s');
  assert.ok(Date.now() - began < 1000, 'it left within a second');
  assert.equal(got.value.title, 'One');
  assert.equal('frame' in got.value, false, 'without a picture');
  assert.deepEqual(got.value.more.map((t) => t.title), ['Two'], 'and with the other films');
});

test('the first film\'s picture follows the list when it is ready, before the others\'', async () => {
  const { maker, asked } = listMaker({ '/films/One.mkv': 120, '/films/Two.mkv': 10 }, 30);
  const offer = await maker.offer('tv', true);
  assert.equal('frame' in offer, false, 'not ready within the wait');
  const sent = [];
  await maker.pictures('tv', (id, frame) => { sent.push([id, frame]); return true; });
  assert.deepEqual(sent, [[offer.id, 'picture of /films/One.mkv'], [offer.more[0].id, 'picture of /films/Two.mkv']]);
  assert.equal(asked.filter((f) => f === '/films/One.mkv').length, 2, 'asked for again, and the maker hands back the one it was already making');
});

test('a picture that is ready in time still goes inside the list, and is not sent twice', async () => {
  const { maker } = listMaker({ '/films/One.mkv': 5, '/films/Two.mkv': 5 }, 200);
  const offer = await maker.offer('tv', true);
  assert.equal(offer.frame, 'picture of /films/One.mkv', 'an older TV app knows the picture only here');
  const sent = [];
  await maker.pictures('tv', (id, frame) => { sent.push([id, frame]); return true; });
  assert.deepEqual(sent, [[offer.more[0].id, 'picture of /films/Two.mkv']]);
});

test('a film with no picture to make does not hold the list either, and nothing is owed', async () => {
  const { maker } = listMaker({ '/films/One.mkv': 5, '/films/Two.mkv': 5 }, 200);
  const none = create({
    store: { list: () => [{ key: 'https://example.com/a.mp4', title: 'A link', at: 1 }], get() {}, remove() {} },
    choose: async (e) => ({ key: e.key, offer: { title: e.title } }), // no `still`: nothing on this Mac to cut a frame from
    episodes: async () => null, picture: () => { throw new Error('not to be asked'); }, over: () => false, gone: async () => null,
  });
  const offer = await none.offer('tv', true);
  assert.deepEqual([offer.title, 'frame' in offer], ['A link', false]);
  const sent = [];
  await none.pictures('tv', (id, frame) => { sent.push([id, frame]); return true; });
  assert.deepEqual(sent, []);
  assert.ok(maker);
});
