'use strict';
// In a folder with other videos beside a series, CH− on the TV offered whatever file came before as the "Previous
// episode": a birthday video before S01E01, or an episode of another show. CH+ has always stayed in the series. CH− does
// too now. A folder without episodes has no series to stay in: there it is still the file before.
// The whole window over main.js's own folder lookup, as a Mac and as Windows; the test is the folder, mpv and the TV.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { macWindow } = require('./helpers/mac-window');

const TV = { id: 'lg', name: 'LG', status: 'online' };
// The two computers Spritz runs on. main.js joins the folder and a name with its own path module, and the window reads
// the path it is handed by the platform its preload names. Here both halves are always one computer's, whichever
// computer runs the suite: with main's half Windows and the window's a Mac, CH+ named "\Videos\Show.S01E02".
const MAC = { folder: '/Videos/', path: path.posix, platform: 'darwin' };
const WINDOWS = { folder: 'C:\\Videos\\', path: path.win32, platform: 'win32' };
// What main.js answers about the folder of a film, as written, when these files are in it (null: it cannot be read).
function lookup(os, files) {
  const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  const a = main.indexOf('async function siblingsOf('), b = main.indexOf('\n  }\n', a); assert.ok(a > 0 && b > a);
  return vm.runInNewContext(main.match(/^const siblingOrder = .*$/m)[0] + '\n(' + main.slice(a, b + 4) + ')',
    { path: os.path, ...require('../src/main/series-next'), fs: { promises: { readdir: async () => { if (!files) throw new Error('gone'); return files.slice(); } } } });
}
// `name`, from a folder with these files, playing on the TV.
async function onTv(os, files, name) {
  const m = macWindow({ platform: os.platform, 'history.recents': () => [], 'receiver.list': () => [TV], 'receiver.pending': () => [], 'receiver.command': () => ({ ok: true }),
    'receiver.play': () => ({ ok: true, mediaId: 'm1' }), fsSiblings: lookup(os, files) });
  await m.settle(); m.run('routeSource(' + JSON.stringify(os.folder + name) + ')'); await m.settle();
  await m.emit('player.onEvent', { type: 'file-loaded' });
  for (const [what, value] of [['duration', 3000], ['time-pos', 60], ['pause', false]]) await m.emit('player.onEvent', { type: 'property-change', name: what, value });
  m.run('playOnReceiver(receiverTargets[0])'); await m.settle(); m.forget();
  return m;
}
// A press of CH− or CH+ on the TV, and the name it is told; null when it is told there is none.
async function press(m, dir, go = false) {
  m.forget(); await m.emit('receiver.onEvent', { type: 'episode', receiverId: 'lg', dir, go });
  const said = m.calls('receiver.command').filter(([, what]) => what === 'episode').map(([, , a]) => a.none ? null : a.title);
  return said.length ? said[0] : undefined;
}
async function check(os, files, want) {
  for (const [name, [prev, next]] of Object.entries(want)) {
    const m = await onTv(os, files, name);
    assert.deepEqual({ prev: await press(m, 'prev'), next: await press(m, 'next') }, { prev, next }, name);
  }
}

const MIXED = ['Zoo visit.mkv', 'Show.S01E10.mkv', 'Show.S01E01.mkv', 'Birthday.mkv', 'Show.S02E01.mkv', 'Show.S01E02.mkv', 'Other.S03E04.mkv', 'notes.txt'];
// The same six on each computer: what the TV is told is a name, and no name depends on how its folder is written.
for (const os of [MAC, WINDOWS]) {
  const on = (what) => (os === WINDOWS ? 'Windows: ' : '') + what;

  test(on('beside other videos, CH− names the episode before in the same series, or says there is none, as CH+ does the other way'), async () => {
    await check(os, MIXED, {
      'Show.S01E01.mkv': [null, 'Show.S01E02'],
      'Show.S01E10.mkv': ['Show.S01E02', 'Show.S02E01'],
      'Show.S02E01.mkv': ['Show.S01E10', null],
      'Other.S03E04.mkv': [null, null], // the only one of its series
      'Zoo visit.mkv': [null, null] // no episode at all: the one before is not its previous episode either
    });
  });

  test(on('it goes by the number, not by where the name sorts; of two copies of an episode both ways pick the same'), async () => {
    await check(os, ['Show - 1x03.mkv', 'Show.S01E01.mkv', 'Show.S01E02.1080p.mkv', 'Show.S01E02.720p.mkv'], {
      'Show - 1x03.mkv': ['Show.S01E02.720p', null], 'Show.S01E01.mkv': [null, 'Show.S01E02.720p']
    });
  });

  test(on('numbered videos without the word episode are a series too, beside others of the same name'), async () => {
    await check(os, ['Lecture 10.mp4', 'Lecture 2.mp4', 'Lecture 1.mp4', 'Intro clip.mp4'], {
      'Lecture 1.mp4': [null, 'Lecture 2'], 'Lecture 10.mp4': ['Lecture 2', null], 'Intro clip.mp4': [null, null]
    });
  });

  test(on('a folder without episodes keeps what it had: the file before, and nothing after'), async () => {
    await check(os, ['Alpha.mkv', 'Beta.mkv', 'Gamma.mkv'], { 'Alpha.mkv': [null, null], 'Beta.mkv': ['Alpha', null], 'Gamma.mkv': ['Beta', null] });
    // The 720 of 720p and the 264 of x264 are numbers in a name, not episodes.
    await check(os, ['First.Film.2010.1080p.x264.mkv', 'Second.Film.2012.720p.mkv', 'Third.Film.2014.1080p.x264.mkv'], {
      'First.Film.2010.1080p.x264.mkv': [null, null], 'Second.Film.2012.720p.mkv': ['First.Film.2010.1080p.x264', null], 'Third.Film.2014.1080p.x264.mkv': ['Second.Film.2012.720p', null]
    });
  });

  test(on('a file no longer in its folder, or in a folder that cannot be read, has neither, as before'), async () => {
    await check(os, null, { 'Show.S01E02.mkv': [null, null] });
    await check(os, ['Show.S01E01.mkv', 'Show.S01E03.mkv'], { 'Show.S01E02.mkv': [null, null] });
    await check(os, ['Alpha.mkv', 'Gamma.mkv'], { 'Beta.mkv': [null, null] });
  });

  test(on('the second press plays the one it named, and nothing when there is none'), async () => {
    const opened = (m) => m.calls('player.load').map(([src]) => src);
    const m = await onTv(os, MIXED, 'Show.S02E01.mkv'); await press(m, 'prev', true); await m.settle();
    assert.deepEqual(opened(m), [os.folder + 'Show.S01E10.mkv']);
    const first = await onTv(os, MIXED, 'Show.S01E01.mkv'); assert.equal(await press(first, 'prev', true), null); await first.settle();
    assert.deepEqual(opened(first), []);
  });
}
