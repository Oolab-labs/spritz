'use strict';
// Per-show language memory for the episodes of a torrent season pack: the pack is the show, as the
// folder is for local files. Same vm slice as language-preference-ownership.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SpritzEpisodeKey = require('../src/renderer/episode-key.js');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const PACK = 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Show.S01';
function fixture(opts = {}) {
  const commands = [], store = {};
  const ctx = { sourceIntent: 1, playbackTargetIntent: 1, currentLocalPath: null, currentKey: opts.currentKey || SpritzEpisodeKey.make(PACK, 0),
    SpritzEpisodeKey, engine: 'mpv', st: {},
    soda: { prefs: { get: async (k) => store[k] || null, save: (k, p) => { store[k] = Object.assign({}, store[k], p); } },
      player: { setProperty: (...args) => commands.push(args) } } };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('function showKeyOf()'), source.indexOf('// mpv emits aid/sid')) +
    '\nthis.apply = applyLangPref; this.manual = recordLangPref; this.showKey = showKeyOf;' +
    // The hook the app calls when the pack's next episode is loaded into mpv. Absent → nothing is reset.
    '\nthis.newFile = typeof resetLangPrefForNewFile === "function" ? resetLangPrefForNewFile : function () {};', ctx);
  return { ctx, commands, store };
}
const ep1Audio = [{ id: 1, lang: 'eng', selected: true }, { id: 2, lang: 'jpn' }];
const ep1Subs = [{ id: 3, lang: 'eng' }, { id: 4, lang: 'spa' }];
// mpv numbers each file's tracks itself: episode 2 lists them in another order.
const ep2Audio = [{ id: 1, lang: 'jpn' }, { id: 2, lang: 'eng', selected: true }];
const ep2Subs = [{ id: 3, lang: 'spa' }, { id: 4, lang: 'eng' }];

test('episode 2 of a season pack re-applies the audio and subtitle language picked on episode 1', async () => {
  const f = fixture();
  await f.ctx.apply(ep1Audio, ep1Subs);
  f.ctx.manual('audio', 'jpn'); f.ctx.manual('sub', 'spa'); // the user's picks on episode 1
  f.commands.length = 0;
  f.ctx.currentKey = SpritzEpisodeKey.make(PACK, 1); // selectTorrentFile(1)
  f.ctx.newFile(); // torrent:ready → mpv loads episode 2
  await f.ctx.apply(ep2Audio, ep2Subs);
  assert.deepEqual(f.commands, [['aid', '1'], ['sid', '3']]);
});

test('a manual pick on episode 2 of a pack is not overridden by the pack preference', async () => {
  const f = fixture();
  f.store[PACK] = { audioLang: 'jpn', subLang: 'spa' };
  f.ctx.currentKey = SpritzEpisodeKey.make(PACK, 1);
  f.ctx.newFile();
  const pending = f.ctx.apply([{ id: 1, lang: 'eng', selected: true }], []); // early, incomplete list
  f.ctx.manual('audio', 'eng'); f.ctx.manual('sub', 'off');
  await pending;
  await f.ctx.apply(ep2Audio, ep2Subs); // the full list arrives after the picks
  assert.deepEqual(f.commands, []);
});

test('a pack episode remembers its choice under the pack, not the episode', async () => {
  const f = fixture({ currentKey: SpritzEpisodeKey.make(PACK, 4) });
  f.ctx.manual('audio', 'jpn');
  assert.deepEqual(Object.keys(f.store), [PACK]);
});

test('single-file torrents and plain URLs still get no show key', () => {
  const f = fixture({ currentKey: PACK });
  assert.equal(f.ctx.showKey(), null);
  f.ctx.currentKey = 'https://example.com/film.mp4';
  assert.equal(f.ctx.showKey(), null);
  f.ctx.manual('audio', 'jpn');
  assert.deepEqual(f.store, {});
});
