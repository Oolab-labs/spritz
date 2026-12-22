'use strict';
/* The new TV player, part 2 (mockup tv-redesign/up-to-par, section 2): one floating card at a time under the icons, for
 * Subtitles, Audio, Episodes and Settings, instead of the side panels. White is where you are, a tick is what is on. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { said } = require('./helpers/tv-page');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const css = source.slice(source.indexOf('<style'), source.indexOf('</style>')).replace(/\/\*[\s\S]*?\*\//g, '');
const KEY = { OK: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, BACK: 461 };
const load = (f) => { try { return require('../webos-receiver/' + f); } catch (e) { return {}; } };
const Scroll = load('card-scroll'), Settings = load('settings-card');
const AUDIO = [{ id: 'a0', lang: 'en', selected: true, channels: 6, codec: 'eac3' }, { id: 'a1', lang: 'fr', channels: 2 }];
const SUBS = [{ id: 's0', lang: 'en', selected: true, readyState: 2 }, { id: 's1', lang: 'fr' }];

function player({ audio = AUDIO, subtitles = SUBS, episodes = true, timing = true } = {}) {
  const doc = { activeElement: null, listeners: {} }, els = {}, calls = [];
  const node = (id) => ({ id, textContent: '', className: '', hidden: false, style: {}, children: [], scrollTop: 0,
    focus() { doc.activeElement = this; if (this.onfocus) this.onfocus(); }, blur() { if (doc.activeElement === this) doc.activeElement = null; },
    click() { if (this.onclick) this.onclick(); }, appendChild(c) { this.children.push(c); }, setAttribute() {}, addEventListener(t, fn) { if (t === 'click') this.onclick = fn; },
    set innerHTML(_) { this.children = []; }, get innerHTML() { return ''; } });
  const el = (id) => els[id] || (els[id] = node(id));
  for (const id of ['track-panel', 'ep-panel', 'set-panel', 'note']) el(id).hidden = true;
  doc.addEventListener = (t, fn) => { doc.listeners[t] = fn; };
  doc.createElement = () => node('');
  doc.body = el('body');
  const ctx = { document: doc, el, window: {}, upNextUp: false, SpritzMessages: require('../webos-receiver/messages'), SpritzTrackMenu: require('../webos-receiver/track-menu'), SpritzEpisodeList: require('../webos-receiver/episode-list'),
    SpritzCardScroll: Scroll, SpritzSettingsCard: Settings, media: { id: 'film', title: 'Show.S01E02.mp4', autoplay: true }, video: { currentTime: 10, paused: false, ended: false, readyState: 4 },
    pendingMetadataLoad: null, uiTimer: null, filmDuration: () => 100, filmTime: (t) => t, bufferedUntil: () => 50, relativeSeekBase: () => 10,
    togglePlayback() { calls.push('toggle'); }, requestPlayback() {}, seekTo(t) { calls.push('seek:' + t); }, stop() { calls.push('stop'); }, hidePairing() {}, idleNav: () => false,
    selectMediaTrack: (kind, id) => calls.push(kind + ':' + id), sendAsk: () => ({ req: null }), episodeState: () => null, Date: { now: () => 0 }, setTimeout: () => 0, clearTimeout() {} };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('var trackInventory ='), source.indexOf('\nfunction selectMediaTrack')), ctx);
  vm.runInContext(source.slice(source.indexOf('/* Episodes sheet'), source.indexOf('/* end Episodes sheet */')), ctx);
  vm.runInContext(source.slice(source.indexOf('/* ---- overlay'), source.indexOf('/* appinfo disables')), ctx);
  ctx.timingOption = () => (timing ? { timing: '0.0 s' } : null);
  ctx.openTiming = () => calls.push('timing');
  ctx.trackInventory = { audio, subtitles };
  if (episodes) ctx.episodesList({ mediaId: 'film', show: 'Show', season: 'Season 1', now: 1, items: [{ n: 1, label: 'Episode 1' }, { n: 2, label: 'Episode 2 \u00b7 The Long Title Of It' }, { n: 3, label: 'Episode 3' }] });
  const press = (...codes) => codes.forEach((c) => doc.listeners.keydown({ keyCode: c, target: doc.activeElement, preventDefault() {}, stopPropagation() {} }));
  const text = (n) => (n.textContent || '') + n.children.map(text).join('');
  const open = () => ['track-panel', 'ep-panel', 'set-panel'].filter((id) => !el(id).hidden);
  return { ctx, el, calls, press, text, open, doc, here: () => text(doc.activeElement), on: () => doc.activeElement && doc.activeElement.id, stage: () => String(el('stage').className).split(' ') };
}

test('each icon opens its own card, with only its own list in it', () => {
  const p = player();
  p.press(KEY.UP, KEY.OK);
  assert.deepEqual(p.open(), ['track-panel']); assert.equal(p.el('track-heading').textContent, 'Subtitles');
  assert.equal(p.el('track-audio-options').hidden, true); assert.equal(p.el('track-subtitle-options').hidden, false);
  assert.equal(p.here(), '\u2713English');
  p.press(KEY.BACK, KEY.RIGHT, KEY.OK);
  assert.equal(p.el('track-heading').textContent, 'Audio'); assert.equal(p.el('track-subtitle-options').hidden, true);
  assert.equal(p.here(), '\u2713English5.1', 'the sound format is beside the name');
  p.press(KEY.LEFT, KEY.RIGHT); assert.equal(p.ctx.trackMenu.kind, 'audio', 'there are no columns to move between');
  p.press(KEY.DOWN, KEY.OK); assert.deepEqual(p.calls, ['audio:a1']); assert.deepEqual(p.open(), []);
});

test('Settings is the last icon: the same choices with what is on now', () => {
  const p = player();
  p.press(KEY.UP, KEY.RIGHT, KEY.RIGHT, KEY.RIGHT); assert.equal(p.on(), 'settings-choice');
  p.press(KEY.OK);
  assert.deepEqual(p.open(), ['set-panel']);
  assert.deepEqual(p.el('set-options').children.map(p.text), ['SubtitlesEnglish', 'AudioEnglish \u00b7 5.1', 'EpisodesEpisode 2']);
  assert.equal(p.here(), 'SubtitlesEnglish');
});

test('from Settings, Back goes up one level: card, Settings, icon, nothing', () => {
  const p = player();
  p.press(KEY.UP, KEY.RIGHT, KEY.RIGHT, KEY.RIGHT, KEY.OK, KEY.DOWN, KEY.OK);
  assert.deepEqual(p.open(), ['track-panel']); assert.equal(p.ctx.trackMenu.kind, 'audio');
  p.press(KEY.BACK); assert.deepEqual(p.open(), ['set-panel']); assert.match(p.here(), /^Audio/, 'on the row it came from');
  p.press(KEY.DOWN, KEY.OK); assert.deepEqual(p.open(), ['ep-panel']);
  p.press(KEY.BACK); assert.deepEqual(p.open(), ['set-panel']); assert.match(p.here(), /^Episodes/);
  p.press(KEY.BACK); assert.deepEqual(p.open(), []); assert.equal(p.on(), 'settings-choice');
  p.press(KEY.BACK); assert.ok(!/\bshow\b/.test(p.el('ui').className)); assert.deepEqual(p.calls, []);
});

test('in Settings a choice of one is shown but cannot be picked', () => {
  const p = player({ audio: [AUDIO[0]], episodes: false });
  p.press(KEY.UP, KEY.RIGHT); assert.equal(p.on(), 'settings-choice', 'no Audio or Episodes icon');
  p.press(KEY.OK); assert.equal(p.el('set-options').children.length, 2);
  p.press(KEY.DOWN); assert.match(p.here(), /^Subtitles/, 'the arrows pass over Audio');
  p.press(KEY.UP); assert.match(p.here(), /^Subtitles/);
});

test('picking inside a card opened from Settings closes everything', () => {
  const p = player();
  p.press(KEY.UP, KEY.RIGHT, KEY.RIGHT, KEY.RIGHT, KEY.OK, KEY.OK, KEY.DOWN, KEY.OK);
  assert.deepEqual(p.calls, ['subtitle:s1']); assert.deepEqual(p.open(), []); assert.equal(p.on(), 'settings-choice');
});

test('Timing stays in view under the list, not at the end of it', () => {
  const p = player();
  p.press(KEY.UP, KEY.OK);
  assert.equal(p.el('track-subtitle-options').children.length, 3, 'Off and two languages');
  assert.deepEqual(p.el('track-foot').children.map(p.text), ['Timing0.0 s']);
  p.press(KEY.UP, KEY.UP); assert.match(p.here(), /^Timing/);
  p.press(KEY.OK); assert.deepEqual(p.calls, ['timing']); assert.deepEqual(p.open(), []);
});

test('Timing opens over the film alone: the controls go away and stay away', () => {
  // Seen on the LG 2026-12-22: the key that opened it showed the controls again straight after.
  const p = player();
  const line = (name) => source.slice(source.indexOf('function ' + name + '('), source.indexOf('\n', source.indexOf('function ' + name + '(')));
  p.ctx.SpritzSubtitleTiming = { number: String };
  vm.runInContext('var timingOpen = false, timingStart = 0;' + line('paintTiming') + line('openTiming'), p.ctx);
  p.press(KEY.UP, KEY.OK, KEY.UP, KEY.UP, KEY.OK);
  assert.equal(p.el('nudge').hidden, false);
  assert.doesNotMatch(p.el('ui').className, /\bshow\b/);
});

test('a film with no subtitles says so, and OK picks nothing', () => {
  const p = player({ subtitles: [], timing: false });
  p.press(KEY.UP, KEY.OK);
  assert.equal(p.el('track-subtitle-options').textContent, 'No subtitles');
  assert.equal(p.doc.activeElement, null, 'the icon let go, or its name shows under the card');
  p.press(KEY.OK, KEY.DOWN); assert.deepEqual(p.calls, []); assert.deepEqual(p.open(), ['track-panel']);
  p.press(KEY.BACK); assert.deepEqual(p.open(), []); assert.equal(p.on(), 'tracks-choice');
});

test('one card at a time: opening another with the pointer closes the first', () => {
  const p = player();
  p.press(KEY.UP, KEY.OK); p.el('episodes-choice').click(); assert.deepEqual(p.open(), ['ep-panel']);
  p.el('settings-choice').click(); assert.deepEqual(p.open(), ['set-panel']);
  p.el('audio-choice').click(); assert.deepEqual(p.open(), ['track-panel']);
});

test('the controls stay up behind a card; subtitles move out from under it, and a message waits for it', () => {
  const p = player();
  p.press(KEY.UP, KEY.OK); p.ctx.subtitleNotice('unavailable');
  assert.ok(p.stage().includes('controls') && p.stage().includes('has-card')); assert.equal(said(p), null, 'both have the same place');
  assert.match(p.el('tracks-choice').className, /\bopen\b/, 'its icon is marked');
  p.doc.listeners.mousemove({}); assert.ok(!p.stage().includes('pointer'), 'the pointer buttons would run into the card');
  p.press(KEY.BACK); assert.equal(said(p)[0], 'Subtitles unavailable'); assert.ok(!p.stage().includes('has-card')); assert.doesNotMatch(p.el('tracks-choice').className, /\bopen\b/);
  assert.match(css, /#stage\.has-card video::-webkit-media-text-track-container\s*\{[^}]*translate\(-350px, -162px\)/);
  assert.doesNotMatch(css, /#ui\.sheet[^{]*\{ visibility: hidden/);
  // The stage once carried the class `card` itself, and the card's own rules squeezed the whole player to 660 px.
  assert.ok(!/c\.push\('card'\)/.test(source));
});

test('while a card is up the subtitles showing are half as wide, and get their width back', () => {
  const p = player(), on = {};
  const track = { mode: 'showing', activeCues: [{ size: 100 }, { size: 40 }], addEventListener(t, fn) { on[t] = fn; }, removeEventListener(t) { delete on[t]; } };
  const [line, own] = track.activeCues;
  p.ctx.video.textTracks = [{ mode: 'disabled' }, track];
  p.press(KEY.UP); assert.equal(line.size, 100);
  p.press(KEY.OK); assert.equal(line.size, 50); assert.equal(own.size, 40, 'a line with its own width keeps it');
  const next = { size: 100 }; track.activeCues = [next]; on.cuechange(); assert.equal(next.size, 50);
  p.press(KEY.BACK); assert.deepEqual([line.size, own.size, next.size], [100, 40, 100]); assert.equal(on.cuechange, undefined);
});

test('the Episodes card ticks the one playing and says each number once', () => {
  const p = player();
  p.press(KEY.UP, KEY.RIGHT, KEY.RIGHT, KEY.OK);
  assert.deepEqual(p.el('ep-options').children.map(p.text), ['Episode 1', '\u2713Episode 2 \u00b7 The Long Title Of It', 'Episode 3']);
  assert.equal(p.here(), 'Episode 3', 'opens on the next one');
});

test('a new film takes an open Settings card with it', () => {
  const p = player();
  p.press(KEY.UP, KEY.RIGHT, KEY.RIGHT, KEY.RIGHT, KEY.OK);
  assert.equal(p.ctx.filmPanelOpen(), true);
  p.ctx.dropFilmPanels(); assert.deepEqual(p.open(), []); assert.equal(p.ctx.filmPanelOpen(), false);
});

test('a card is as tall as its list, up to a limit; past it the row in hand stays in the middle', () => {
  const short = Scroll.view([68, 68, 68], 1, 460);
  assert.deepEqual(short, { height: 204, scroll: 0, up: false, down: false, thumb: null });
  const many = Array(36).fill(68), H = 36 * 68;
  assert.equal(Scroll.view(many, 0, 460).scroll, 0); assert.equal(Scroll.view(many, 0, 460).up, false);
  const mid = Scroll.view(many, 18, 460);
  assert.equal(mid.scroll, 18 * 68 + 34 - 230); assert.ok(mid.up && mid.down);
  const end = Scroll.view(many, 35, 460);
  assert.equal(end.scroll, H - 460, 'no empty space after the last row'); assert.equal(end.down, false);
  assert.equal(end.thumb.top + end.thumb.height, 460, 'the scroll mark reaches the end too');
});
