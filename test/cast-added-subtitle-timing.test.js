'use strict';

// Over Google Cast, a subtitle FILE (one you added, or one found online) showed lines from the wrong part of the film
// whenever the stream did not start at 0:00.
//
// A stream cut from the middle counts from zero at its origin, the keyframe it starts on. Subtitles inside the film
// are cut to that origin (subSeekArgs). A subtitle file was converted whole, every line at its film time, so 1:40 into
// the film the TV was showing the lines for 0:00. Seen on an LG 55NANO80T6A on 2026-12-30: the stream started at 100 s
// and the file handed to the TV began "00:03.000 --> FLASH 0:03".
//
// ffmpeg cannot do the cut for a file: seeking before it makes the line before the origin the new zero (every line
// late by however long that line had been showing), seeking after it drops lines and moves nothing. So the converted
// file is rebased in vtt-rebase.js.
//
// runSubExtract is cut out of lanserver.js as test/mkv-subextract-stale-origin.test.js does, but run with the real
// ffmpeg, the real file system and the real helpers.

const os = require('os');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const lan = require('../src/main/lanserver');
const { subInput } = require('../src/main/subtitle-text');
const { trimToCompleteCues, coverageEnd } = require('../src/main/vtt-window');

const { tool } = require('./helpers/ffmpeg');
const FFMPEG = tool('ffmpeg');
const SKIP = !FFMPEG ? 'ffmpeg not installed' : false;

const source = fs.readFileSync(path.join(__dirname, '../src/main/lanserver.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, 'source markers moved: ' + from); return source.slice(a, b); };

// A line every 3 s, each saying its own film time: "LINE 1:42" starts at 1:42.
const stamp = (t) => { const p = (n, w = 2) => String(n).padStart(w, '0'); return p(Math.floor(t / 3600)) + ':' + p(Math.floor(t / 60) % 60) + ':' + p(Math.floor(t) % 60) + ',' + p(Math.round((t % 1) * 1000), 3); };
function subtitleFile(dir) {
  const cues = [];
  for (let k = 1; k < 80; k++) { const t = 3 * k; cues.push(`${k}\n${stamp(t)} --> ${stamp(t + 1.5)}\nLINE ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}\n`); }
  const file = path.join(dir, 'added.en.srt'); fs.writeFileSync(file, cues.join('\n')); return file;
}

// What the TV is given for an added subtitle file when the stream starts at `origin` seconds of the film.
function servedSubtitle(origin, subDelay = 0) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-castsub-'));
  const srt = subtitleFile(work);
  const req = new EventEmitter(); req.destroyed = false;
  const res = new EventEmitter(); Object.assign(res, { writableEnded: false, writeHead() {}, end() {} });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the subtitle was never served')), 20000);
    const ctx = {
      mkvEntry: { token: 't', subs: [{ name: 'x0', kind: 'external', ref: srt }], subCache: {}, input: '/film.mkv', startSec: origin, origin, originAt: origin, subDelay },
      mkvSubProcs: [], path, remuxRoot: work, newToken: () => 'served', clog() {}, Date, fs, process,
      safeStat: (f) => { try { return fs.statSync(f); } catch (e) { return null; } },
      subInput, subSeekArgs: lan.subSeekArgs, trimToCompleteCues, coverageEnd, FFMPEG, SUB_BUDGET_MS: 15000, SUB_GRACE_MS: 1000,
      spawn, setTimeout, clearTimeout,
      serveFile: (_q, _r, f) => { clearTimeout(timer); const text = fs.readFileSync(f, 'utf8'); fs.rmSync(work, { recursive: true, force: true }); resolve(text); },
    };
    Object.assign(ctx, require('../src/main/vtt-rebase')); // rebaseVtt, moveVtt
    vm.createContext(ctx);
    vm.runInContext(slice('function shiftVtt(', '\n}\n') + '\n}\nthis.shiftVtt = shiftVtt;', ctx);
    vm.runInContext(slice('  function subIsPartial(', '  function serveMkvStream('), ctx);
    ctx.runSubExtract(req, res, 't', 'x0.vtt', () => {});
  });
}
// [{ start, end, text }] in seconds, whatever shape the times are written in.
function cues(vtt) {
  const sec = (s) => s.split(':').reduce((a, n) => a * 60 + Number(n), 0);
  return [...vtt.matchAll(/^(\S+) --> (\S+)[^\n]*\n([^\n]*)/gm)].map((m) => ({ start: sec(m[1]), end: sec(m[2]), text: m[3] }));
}

test('over Google Cast, an added subtitle file is timed from where the stream starts', { skip: SKIP, timeout: 30000 }, async () => {
  const list = cues(await servedSubtitle(100));
  const line = list.find((c) => c.text === 'LINE 1:42');
  assert.ok(line, 'the line for 1:42 is in what the TV gets');
  assert.ok(Math.abs(line.start - 2) < 0.01, `the line for 1:42 is at ${line.start} s of a stream that starts at 1:40; it belongs at 2 s`);
  assert.ok(Math.abs(line.end - 3.5) < 0.01, 'and it lasts as long as it did');
  // 1:39 to 1:40.5 is showing when the stream starts: it is kept, from the first moment, for the half second it has left.
  const showing = list.find((c) => c.text === 'LINE 1:39');
  assert.ok(showing && showing.start === 0 && Math.abs(showing.end - 0.5) < 0.01, 'the line already showing at the start is kept for what is left of it');
  assert.ok(!list.some((c) => c.text === 'LINE 1:36'), 'lines that ended before the stream starts are left out');
  assert.ok(list.every((c) => c.start >= 0 && c.end > c.start), 'no line has a negative or empty time');
});

test('over Google Cast, an added subtitle file is left as it is when the stream starts at 0:00', { skip: SKIP, timeout: 30000 }, async () => {
  const list = cues(await servedSubtitle(0));
  assert.equal(list.length, 79);
  assert.deepEqual([list[0].start, list[0].text], [3, 'LINE 0:03']);
});

// The subtitle sync nudge in the Mac's Subtitles menu during a Google Cast (0.5 s earlier or later) moved nothing in the
// first hour of a stream. It looked for times written with hours, and ffmpeg writes them without until the first hour
// is over ("00:03.000", then "01:00:03.000"). The nudge loads the stream again, so the film stuttered and the lines
// stayed where they were.
test('over Google Cast, the subtitle sync nudge moves lines in the first hour too', { skip: SKIP, timeout: 30000 }, async () => {
  const at = (list, text) => list.find((c) => c.text === text).start;
  assert.equal(at(cues(await servedSubtitle(0, 0.5)), 'LINE 0:03'), 3.5, 'half a second later');
  assert.equal(at(cues(await servedSubtitle(0, -0.5)), 'LINE 0:03'), 2.5, 'half a second earlier');
  assert.equal(at(cues(await servedSubtitle(100, 0.5)), 'LINE 1:42'), 2.5, 'and on a stream that starts partway through');
  const early = cues(await servedSubtitle(0, -3.5));
  assert.deepEqual([early[0].start, early[0].end, early[0].text], [0, 1, 'LINE 0:03'], 'a line moved before the start begins at zero, with what is left of it');
});
