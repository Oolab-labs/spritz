'use strict';
// The show's subtitle language and the Spritz Receiver (fix 2026-12-17). Measured on the LG: English picked on the TV was
// never saved, and English saved on the Mac never reached the TV, so the next episode on the TV started with subtitles
// off. Same renderer vm slice as language-preference-season-pack.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SpritzEpisodeKey = require('../src/renderer/episode-key.js');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const PACK = 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Show.S01';

function fixture(opts = {}) {
  const store = Object.assign({}, opts.store);
  const ctx = { SpritzLocalPath: require('../src/renderer/local-path'), PLATFORM: '', sourceIntent: 1, playbackTargetIntent: 1, currentLocalPath: opts.currentLocalPath || null,
    currentKey: opts.currentKey || null, SpritzEpisodeKey, engine: opts.engine || 'receiver', st: {},
    soda: { prefs: { get: async (k) => store[k] || null, save: (k, p) => { store[k] = Object.assign({}, store[k], p); } },
      player: { setProperty: () => {} } } };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('function showKeyOf()'), source.indexOf('// mpv emits aid/sid')) +
    '\nthis.chose = typeof noteReceiverSubtitleChoice === "function" ? noteReceiverSubtitleChoice : null;' +
    '\nthis.saved = typeof receiverSubLang === "function" ? receiverSubLang : null;', ctx);
  return { ctx, store };
}

test('a subtitle language picked on the TV is saved for the local folder', () => {
  const f = fixture({ currentLocalPath: '/films/Show S01/Show.S01E01.mkv' });
  assert.equal(typeof f.ctx.chose, 'function');
  f.ctx.chose('eng');
  assert.deepEqual(f.store['/films/Show S01'], { subLang: 'eng' });
});
test('a subtitle language picked on the TV is saved for the season pack', () => {
  const f = fixture({ currentKey: SpritzEpisodeKey.make(PACK, 2) });
  f.ctx.chose('spa');
  assert.deepEqual(f.store[PACK], { subLang: 'spa' });
});
test('Off picked on the TV is saved as Off; a track with no language saves nothing', () => {
  const f = fixture({ currentLocalPath: '/films/Show S01/Show.S01E01.mkv' });
  f.ctx.chose('off');
  assert.deepEqual(f.store['/films/Show S01'], { subLang: 'off' });
  const g = fixture({ currentLocalPath: '/films/Show S01/Show.S01E01.mkv' });
  g.ctx.chose(null);
  assert.deepEqual(g.store, {});
});
test('the show\'s saved subtitle language is what a cast to the TV asks for', async () => {
  const f = fixture({ engine: 'mpv', currentLocalPath: '/films/Show S01/Show.S01E02.mkv', store: { '/films/Show S01': { subLang: 'eng', subDelay: 0.3 } } });
  assert.equal(typeof f.ctx.saved, 'function');
  assert.equal(await f.ctx.saved(), 'eng');
  const none = fixture({ engine: 'mpv', currentLocalPath: '/films/Other/film.mkv' });
  assert.equal(await none.ctx.saved(), undefined);
  const url = fixture({ engine: 'mpv' }); // a URL is no show
  assert.equal(await url.ctx.saved(), undefined);
});
