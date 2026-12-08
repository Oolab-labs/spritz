'use strict';
// rc.19 audit #2 (measured on the LG 2026-12-08): a subtitle line on screen when a film stopped stayed
// drawn over the next films, which had no subtitles, and over the "Can't play" screen, until the app
// was relaunched. stop() left the tracks alone, and every other path removed <track> elements while
// they were still showing; webOS keeps the last cue painted when a showing track is removed.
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

function track(log, mode) {
  const t = { mode };
  return { track: t, remove() { log.push('remove:' + t.mode); } };
}

test('a subtitle track is switched off before it is taken out of the page', () => {
  const log = [];
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(body('dropSubtitleTrack'), ctx);
  ctx.dropSubtitleTrack(track(log, 'showing'));
  assert.deepEqual(log, ['remove:disabled']);
});

test('clearing subtitles turns off every text track, ours and the film\'s own', () => {
  const log = [];
  const ours = [track(log, 'showing'), track(log, 'hidden')];
  const inband = { mode: 'showing' };
  const ctx = { video: { querySelectorAll: () => ours, textTracks: [inband] } };
  vm.createContext(ctx);
  vm.runInContext(body('dropSubtitleTrack') + body('clearSubtitles'), ctx);
  ctx.clearSubtitles();
  assert.deepEqual(log, ['remove:disabled', 'remove:disabled']);
  assert.equal(inband.mode, 'disabled');
});

test('stop, a new film and a fatal error all clear the subtitles', () => {
  assert.match(body('stop'), /clearSubtitles\(\)/, 'stop');
  assert.match(body('load'), /clearSubtitles\(\)/, 'load');
  const errorPath = source.slice(source.indexOf("if (name === 'error') {"), source.indexOf("report('idle');", source.indexOf("if (name === 'error') {")));
  assert.match(errorPath, /clearSubtitles\(\)/, 'fatal media error');
});

test('no subtitle track is removed without being switched off first', () => {
  const rest = source.replace(body('dropSubtitleTrack'), '');   // the one place allowed to remove
  assert.doesNotMatch(rest, /\bnode\.remove\(\)/);
  assert.doesNotMatch(rest, /\btrack\.remove\(\)/);
});
