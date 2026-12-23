'use strict';
// A film opened with Resume and handed straight to the TV started there at 0:00 (scope 2026-12-15, "browse from
// the TV"). file-loaded called continueOnReceiver at once; maybeOfferResume was still reading the saved position,
// and the Mac took the TV's start point from mpv, which had not moved yet. The hand-off now waits for the resume
// decision and sends the position it settled on.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const withTvRequest = require('./helpers/tv-request-ctx');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
function body(name) {
  const start = source.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name);
  let depth = 0, i = source.indexOf('{', start);
  for (; i < source.length; i++) { if (source[i] === '{') depth++; else if (source[i] === '}' && --depth === 0) break; }
  return (source.slice(start - 6, start) === 'async ' ? 'async ' : '') + source.slice(start, i + 1);
}

function setup(saved) {
  const plays = [];
  const ctx = {
    currentKey: '/films/F.mkv', pendingResume: '/films/F.mkv', engine: 'mpv', resumeReady: false, resumeFloor: 0,
    st: { currentTime: 0, duration: 3800 }, receiverAdvanceId: 'lg-1', STOPPED_ON_TV: 'stopped-on-tv', receiverSelection: 0,
    receiverTargets: [{ id: 'lg-1', status: 'online' }],
    subtitleOwner: () => 1, ownsSubtitle: () => true, receiverSubLang: async () => undefined, updateNowPlaying() {}, toast() {}, flashCastError() {}, enterReceiver() {},
    soda: {
      history: { get: () => new Promise((r) => setTimeout(() => r(saved), 5)) },
      player: { seek() {}, pause() {} },
      receiver: { play: (id, opts) => { plays.push({ id, opts }); return Promise.resolve({ ok: true, mediaId: 'm' }); } }
    }
  };
  vm.createContext(withTvRequest(ctx));
  vm.runInContext([body('maybeOfferResume'), body('continueOnReceiver'), body('playOnReceiver')].join('\n') +
    '\nthis.offer = maybeOfferResume; this.cont = continueOnReceiver;', ctx);
  return { ctx, plays };
}

test('a direct resume handed to the TV starts the TV at the resume point', async () => {
  const { ctx, plays } = setup({ pos: 1200, dur: 3800 });
  await ctx.offer().then(ctx.cont);
  assert.equal(plays.length, 1);
  assert.equal(plays[0].id, 'lg-1');
  assert.equal(plays[0].opts && plays[0].opts.startSec, 1200);
});

test('with nothing to resume, the Mac decides as before (where mpv is)', async () => {
  const { ctx, plays } = setup(null);
  await ctx.offer().then(ctx.cont);
  assert.equal(plays[0].opts, undefined);
});

test('file-loaded hands to the TV only after the resume decision', () => {
  assert.match(source, /const resumed = maybeOfferResume\(\); handBackAfterLoad\(\); updateNowPlaying\(\);\n(?:\s*\/\/.*\n)*\s*const handIntent = sourceIntent, handKey = currentKey;\n\s*resumed\.then\(\(at\) => \{ if \(receiverAdvanceId && handIntent === sourceIntent && handKey === currentKey\) return continueOnReceiver\(at\); \}\);/);
});

test('the Mac takes a given start point, else where mpv is', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  assert.match(main, /ipcMain\.handle\('receiver:play', \(_e, \{ receiverId, startSec, subLang, audioLang, req \} = \{\}\) =>/);
  assert.match(main, /const startSec = Number\.isFinite\(opts && opts\.startSec\) && opts\.startSec >= 0 \? opts\.startSec : \(mpvPos\(\) \|\| lastAvTime \|\| 0\);/);
  const preload = fs.readFileSync(path.join(__dirname, '../src/preload/preload.js'), 'utf8');
  assert.match(preload, /play: \(receiverId, opts\) => ipcRenderer\.invoke\('receiver:play', \{ receiverId, startSec: opts && opts\.startSec, subLang: opts && opts\.subLang, audioLang: opts && opts\.audioLang, req: opts && opts\.req \}\)/);
});
