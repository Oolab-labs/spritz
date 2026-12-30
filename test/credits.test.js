'use strict';
// Where a film's credits start (credits.js, 2026-12-22): the end of the last line of dialogue, then the first cut to
// black after it. Measured on four episodes and a film: within 5 s of the picture's own cut on all of them that were
// checked by eye, where "the last tenth, at most 5 minutes" was up to 70 s off.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const C = require('../src/main/credits');

// Lines every 6 s from `from` to `to`, then the extra ones. Times in seconds.
const talk = (from, to, ...more) => { const v = []; for (let s = from; s + 3 <= to; s += 6) v.push([s, s + 3]); v.push([to - 2, to]); return v.concat(more); };
const T = (lines, over) => Object.assign({ forced: false, sdh: false, lines }, over);

// ---- which silence holds the credits ----
test('the credits follow the last line of dialogue', () => {
  assert.deepEqual(C.dialogueEnd([T(talk(1500, 1852))], 2100), { at: 1852, until: 2100 });
});
test('a lone line after the credits does not hide them', () => { // the film: a last word 1 s before the end
  assert.deepEqual(C.dialogueEnd([T(talk(5300, 5628, [5997, 5999]))], 6000), { at: 5628, until: 5997 });
});
test('a scene after the credits does not hide them either', () => {
  assert.deepEqual(C.dialogueEnd([T(talk(1500, 1800, ...talk(2000, 2040)))], 2045), { at: 1800, until: 2000 });
});
test('a quiet stretch in the story is never taken for the credits', () => {
  // Translated song lyrics run to the end; 70 s without a word, much earlier, is not where the film ends.
  assert.equal(C.dialogueEnd([T(talk(900, 1040, ...talk(1110, 1595)))], 1600), null);
});
test('too few lines to go by: no answer', () => { // a concert, or a track that only translates signs
  assert.equal(C.dialogueEnd([T([[1000, 1003], [1200, 1204]])], 1600), null);
  assert.equal(C.dialogueEnd([], 1600), null);
  assert.equal(C.dialogueEnd([T([])], 1600), null);
});
test('extra lines in some languages do not move it: the earliest end two tracks share is the story\'s', () => {
  const end = (at, ...more) => T(talk(5300, at, ...more)), D = 6000;
  // As on the film: most languages translate its title 10 s later, two also name their translator in the credits.
  const tracks = [end(5628, [5635, 5638]), end(5628), end(5628, [5635, 5638], [5796, 5799]), end(5628, [5635, 5638], [5796, 5799], [5993, 5995]), end(5628, [5997, 5999])];
  assert.equal(C.dialogueEnd(tracks, D).at, 5628);
  assert.equal(C.dialogueEnd([T(talk(1500, 1852)), T(talk(1500, 1880))], 2100).at, 1852, 'no two agree: the first');
});
test('forced and hard-of-hearing tracks are only used when there is nothing better', () => {
  const sdh = T(talk(1500, 1880), { sdh: true }), forced = T(talk(1500, 1700), { forced: true }), few = T([[1510, 1512], [1600, 1603]]);
  assert.equal(C.dialogueEnd([forced, few, sdh, T(talk(1500, 1852))], 2100).at, 1852);
  assert.equal(C.dialogueEnd([forced, sdh], 2100).at, 1880, 'they add music and effects, so a little late is the worst they do');
  assert.equal(C.dialogueEnd([forced], 2100), null);
});
test('lines that overlap or arrive out of order', () => {
  assert.equal(C.dialogueEnd([T(talk(1500, 1852, [1700, 1859]).reverse())], 2100).at, 1859);
});

// ---- real films, small ones ----
const { tool } = require('./helpers/ffmpeg'); // where this computer keeps one, if it has one
const ffmpeg = tool('ffmpeg'), ffprobe = tool('ffprobe'), skip = ffmpeg && ffprobe ? false : 'no ffmpeg here';
const stamp = (s) => new Date(s * 1000).toISOString().slice(11, 23).replace('.', ',');
// A moving picture, black from `black` for `blackFor` s, then "credits" (another moving picture), with subtitles.
function film(dir, name, { dur = 480, black = 340, blackFor = 2, lines }) {
  const out = path.join(dir, name + '.mkv'), srt = path.join(dir, name + '.srt');
  if (lines) fs.writeFileSync(srt, lines.slice().sort((a, b) => a[0] - b[0]).map(([a, b], i) => (i + 1) + '\n' + stamp(a) + ' --> ' + stamp(b) + '\nLine ' + i + '\n').join('\n'));
  const draw = black === null ? 'null' : "drawbox=t=fill:color=black:enable='between(t," + black + ',' + (black + blackFor) + ")'";
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=5:duration=' + dur, ...(lines ? ['-i', srt] : []), '-vf', draw,
    '-map', '0:v', ...(lines ? ['-map', '1:s', '-c:s', 'srt'] : []), '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '25', out], { timeout: 30000 });
  return out;
}
// Windows keeps a file for a moment after the ffmpeg that was reading it is stopped, hence the retries.
const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-credits-')); t.after(() => fs.rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })); return d; };
const near = (r, want) => assert.ok(r && Math.abs(r.at - want) <= 1, 'wanted about ' + want + ', got ' + JSON.stringify(r));

test('on a real file: ordinary credits, and a line or a scene after them', { skip, timeout: 60000 }, async (t) => {
  const dir = tmp(t), find = (f) => C.find(f, { ffmpeg, ffprobe });
  const plain = film(dir, 'plain', { lines: talk(10, 330) }), late = film(dir, 'late', { lines: talk(10, 330, [477, 479]) }),
    scene = film(dir, 'scene', { lines: talk(10, 330, ...talk(430, 470)) });
  const [a, b, c] = await Promise.all([find(plain), find(late), find(scene)]);
  near(a, 340); near(b, 340); near(c, 340);
  assert.ok(Math.abs(a.dur - 480) < 1, 'and the length of the file it was measured on');
});

test('no answer without subtitles, without a cut to black, or from something that is not a film', { skip, timeout: 60000 }, async (t) => {
  const dir = tmp(t), find = (f) => C.find(f, { ffmpeg, ffprobe }), junk = path.join(dir, 'junk.mkv');
  fs.writeFileSync(junk, 'not a film');
  const [a, b] = [film(dir, 'mute', {}), film(dir, 'nocut', { black: null, lines: talk(10, 330) })];
  assert.deepEqual(await Promise.all([find(a), find(b), find(junk), find(path.join(dir, 'gone.mkv')), find('http://127.0.0.1/x.mkv'), find('-version')]), [null, null, null, null, null, null]);
});

test('a black picture during the last scene, before its last line, is not the credits', { skip, timeout: 60000 }, async (t) => {
  assert.equal(await C.find(film(tmp(t), 'early', { black: 300, lines: talk(10, 330) }), { ffmpeg, ffprobe }), null);
});

// ---- which files it looks at, and when ----
test('only files on this Mac\'s own drives: reading a network drive would compete with playing from it', () => {
  const mounts = ['/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)', '/dev/disk3s5 on /System/Volumes/Data (apfs, local, journaled, nobrowse)',
    '/dev/disk5s1 on /Volumes/Films (hfs, local, nodev)', '//me@nas/films on /Volumes/NAS (smbfs, nodev, nosuid, mounted by me)', 'nas:/tv on /Volumes/Films/tv (nfs, nodev)'].join('\n');
  const ok = (f) => C.onLocalDrive(f, mounts);
  assert.equal(ok('/Users/me/Movies/a.mkv'), true);
  assert.equal(ok('/Volumes/Films/a.mkv'), true);
  assert.equal(ok('/Volumes/NAS/a.mkv'), false);
  assert.equal(ok('/Volumes/Films/tv/a.mkv'), false, 'the innermost mount decides');
  assert.equal(ok('/Volumes/Films2/a.mkv'), true, 'a name that only starts the same');
  assert.equal(C.onLocalDrive('/a.mkv', ''), false, 'nothing known about the drives: leave it alone');
});

// Windows has no mount table: a share says so in its spelling, and a drive letter is a network drive when `net use`
// lists it as mapped to one. The list below is `net use` as Windows prints it.
test('Windows: only files on this computer\'s own drives, by the spelling of the path and the list of mapped drives', () => {
  const mapped = ['New connections will be remembered.', '', '', 'Status       Local     Remote                    Network', '',
    '-------------------------------------------------------------------------------',
    'OK           Z:        \\\\nas\\films               Microsoft Windows Network',
    'Disconnected Y:        \\\\old-server\\a share with a long name',
    '                                                Microsoft Windows Network',
    'OK                     \\\\nas\\IPC$                Microsoft Windows Network',
    'The command completed successfully.', ''].join('\r\n');
  const ok = (f) => C.onLocalDriveWindows(f, mapped);
  assert.equal(ok('C:\\Users\\me\\Videos\\a.mkv'), true);
  assert.equal(ok('D:/Films/a.mkv'), true, 'either slash');
  assert.equal(ok('Z:\\Show\\a.mkv'), false, 'a letter mapped to a share');
  assert.equal(ok('z:\\Show\\a.mkv'), false, 'in either case');
  assert.equal(ok('Y:\\a.mkv'), false, 'mapped, though the share has dropped: the very drive that must not be read');
  assert.equal(ok('\\\\nas\\films\\a.mkv'), false, 'a share, by its spelling');
  assert.equal(ok('/Films/a.mkv'), false, 'no drive named: leave it alone');
  assert.equal(C.onLocalDriveWindows('C:\\a.mkv', ''), true, 'no drive is mapped');
  assert.equal(C.onLocalDriveWindows('C:\\a.mkv', 'There are no entries in the list.\r\n'), true);
  assert.equal(C.onLocalDriveWindows('Z:\\a.mkv', undefined), true, 'the list could not be had: a drive letter is taken for this computer\'s own');
});

function watcher(over) {
  const log = [], found = []; let now = 0;
  const w = C.createWatcher(Object.assign({ known: () => false, fileOf: async (k) => '/disk/' + k, find: async (f) => { log.push(f); return { at: 1874, dur: 2100 }; },
    found: (k, r, title) => found.push([k, r.at, title]), log() {}, now: () => now }, over));
  return { log, found, see: async (key, sec, dur = 2100, title = 'T') => { now = sec * 1000; await w(key, dur, title); } };
}
test('it looks once per film, and not in the first minute, when opening it is what matters', async () => {
  const w = watcher();
  await w.see('a', 0); await w.see('a', 30); assert.deepEqual(w.log, []);
  await w.see('a', 61); await w.see('a', 66); await w.see('a', 600);
  assert.deepEqual(w.log, ['/disk/a']);
  assert.deepEqual(w.found, [['a', 1874, 'T']]);
  await w.see('b', 605); await w.see('b', 670); assert.deepEqual(w.log, ['/disk/a', '/disk/b'], 'the next one has its own minute');
});
test('it waits for the whole file, and skips what it knows and what is too short', async () => {
  let whole = false;
  const w = watcher({ fileOf: async () => (whole ? '/disk/x' : null) });
  for (const s of [0, 61, 66, 71]) await w.see('x', s);
  assert.deepEqual(w.log, [], 'still downloading');
  whole = true; await w.see('x', 76); assert.deepEqual(w.log, ['/disk/x']);
  let asked = 0; const nas = watcher({ fileOf: async () => { asked++; return false; } });
  for (const s of [0, 61, 66, 71]) await nas.see('nas', s);
  assert.deepEqual([asked, nas.log], [1, []], 'on a network drive: asked once, not every 5 s');
  const k = watcher({ known: () => true }); await k.see('a', 0); await k.see('a', 61); assert.deepEqual(k.log, []);
  const s = watcher(); await s.see('clip', 0, 90); await s.see('clip', 61, 90); assert.deepEqual(s.log, []);
});
test('one at a time, and a failure is not an error', async () => {
  let release; const gate = new Promise((r) => { release = r; }), seen = [];
  const w = watcher({ find: async (f) => { seen.push(f); await gate; throw new Error('disk gone'); } });
  await w.see('a', 0); const first = w.see('a', 61);
  await new Promise((r) => setImmediate(r));
  await w.see('b', 62); await w.see('b', 130); assert.deepEqual(seen, ['/disk/a'], 'b waits for a');
  release(); await first; assert.deepEqual(w.found, []);
});
