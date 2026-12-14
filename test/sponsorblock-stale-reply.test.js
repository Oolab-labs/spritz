'use strict';
// Sweep 2026-12-14 (SWEEP-partial-output-2026-12-14.md): turning on "Skip sponsors" fetches segments for
// the YouTube video playing now, but the reply was written into sponsorSegments with no check that the
// same source was still playing. Open another source before it returns (the request may take 6 s) and
// the old video's segments are applied to the new one: the playhead hook seeks past them at arbitrary
// times. The load path already guards its own fetch with `currentKey === s`.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function harness() {
  const pending = [];
  const box = { checked: false };
  const ctx = {
    settings: {}, skipSponsors: false, sponsorSegments: [], currentKey: 'https://www.youtube.com/watch?v=AAAAAAAAAAA',
    $: () => box, saveSettings() {},
    youtubeId: (k) => (/v=([\w-]{11})/.exec(k || '') || [])[1] || null,
    soda: { sponsorSegments: (v) => new Promise((resolve) => pending.push({ v, resolve })) },
  };
  vm.createContext(ctx);
  vm.runInContext(slice('function setSkipSponsors(on) {', '\nfunction ', 1) + '\nthis.setSkipSponsors = setSkipSponsors;', ctx);
  return { ctx, pending };
}

test('a reply for the previous video is dropped once another source is playing', async () => {
  const h = harness();
  h.ctx.setSkipSponsors(true);
  assert.equal(h.pending.length, 1);
  h.ctx.currentKey = '/Users/me/Movies/film.mkv'; h.ctx.sponsorSegments = []; // the user opened a local film
  h.pending[0].resolve([{ start: 10, end: 40, cat: 'sponsor' }]);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(vm.runInContext('sponsorSegments', h.ctx), [], 'the old video\'s segments were applied to the film');
});

test('a reply for the video still playing is applied', async () => {
  const h = harness();
  h.ctx.setSkipSponsors(true);
  h.pending[0].resolve([{ start: 10, end: 40, cat: 'sponsor' }]);
  await new Promise((r) => setImmediate(r));
  assert.equal(vm.runInContext('sponsorSegments.length', h.ctx), 1);
});
