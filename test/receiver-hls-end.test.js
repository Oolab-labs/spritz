'use strict';
// Measured on the LG 2026-12-08: at the end of a film streamed as HLS (an EVENT playlist, duration Infinity),
// the webOS player sets currentTime to Infinity and never fires `ended`, even once the playlist carries
// #EXT-X-ENDLIST. The TV never reported "ended", so the Mac never learned the film was over: no Up Next, no next
// episode, and the TV sat on a blank, "playing" film. The TV now treats a clock that has run out as the end.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

function body(name) {
  const start = source.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name + ' exists');
  let depth = 0, i = source.indexOf('{', start);
  for (; i < source.length; i++) { if (source[i] === '{') depth++; else if (source[i] === '}' && --depth === 0) break; }
  return source.slice(start, i + 1);
}

function tv({ currentTime = Infinity, paused = false, seeking = false, played = true, id = 'film' } = {}) {
  const sent = [];
  const ctx = { media: { id }, video: { currentTime, paused, seeking, ended: false }, startSawPlaying: played,
    report: (s) => sent.push(s), sendPosition() {}, paint() {} };
  vm.createContext(ctx);
  vm.runInContext(body('checkRanOut') + body('filmEnded'), ctx);
  return { ctx, sent };
}

test('a playing HLS film whose clock has run out to Infinity is reported as ended, once', () => {
  const t = tv();
  t.ctx.checkRanOut();
  assert.deepEqual(t.sent, ['ended']);
  assert.equal(t.ctx.filmEnded(), true, 'the TV shows it as finished');
  t.ctx.checkRanOut();
  assert.deepEqual(t.sent, ['ended'], 'not again every second');
});

test('no false end: a normal clock, a paused or seeking film, a film not yet started, or nothing loaded', () => {
  for (const o of [{ currentTime: 140 }, { paused: true }, { seeking: true }, { played: false, currentTime: NaN }, { played: false }, { id: null }]) {
    const t = tv(o);
    t.ctx.checkRanOut();
    assert.deepEqual(t.sent, [], JSON.stringify(o));
    assert.equal(t.ctx.filmEnded(), false);
  }
});

test('the one-second clock checks for it, and the screen and greeting use the same end', () => {
  const timer = source.slice(source.indexOf('posTimer = setInterval('), source.indexOf('}, 1000);', source.indexOf('posTimer = setInterval(')));
  assert.match(timer, /checkRanOut\(\)/);
  assert.match(source, /if \(filmEnded\(\)\) list\.unshift\('Finished'\);/);
  assert.match(source, /state: filmEnded\(\) \? 'ended'/);
});
