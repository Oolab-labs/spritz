'use strict';
// Info on the TV (step 5 of the TV app plan; approved mockup tv-redesign/whole-app: `infomenu`, `infohome`): the numbers
// the TV already has, in the panel every other choice uses. It takes the place of the panel that pressing 0 five times
// used to show, which nobody could find.
//
//   In a film: the last row of Settings, under a line. The picture, how much of the film is ready ahead, dropped frames,
//   and for a film that is being downloaded its speed and sources. Read anew each second while it is up.
//   A number the TV does not have is a dash in a film (the rows keep their place), and no row on home. Never a guess.
//   No verdict, graph, waits, test or report: those are the next step of the plan.
//   Back, or OK on its one button, returns to Settings on the Info row.
//
// The words are tested on their own; the rest is the whole TV page, run as written.
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { tv, film } = require('./helpers/tv-page');
const load = (f) => { try { return require('../webos-receiver/' + f); } catch (e) { return {}; } };
const I = load('info'), S = load('settings-card');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const text = (n) => (n.textContent || '') + (n.children || []).map(text).join('');

test('a film\u2019s numbers, as the TV has them', () => {
  assert.deepEqual(I.film({ size: '1080p', height: 1080, picture: null, currentTime: 963.4, bufferedEnd: 1011.4, dropped: 3, total: 37680, download: { rate: 4200000, sources: 18 } }),
    [['Picture', '1080p \u00b7 SDR'], ['Ready ahead', '48 s'], ['Dropped frames', '3 of 37 680'], ['Download', '4.2 MB/s \u00b7 18 sources']]);
  const pic = (o) => I.film(o)[0][1];
  assert.equal(pic({ size: '4K', height: 1606, picture: 'hdr10' }), '4K \u00b7 HDR10');
  assert.equal(pic({ size: '4K', height: 2160, picture: 'sdr-converted' }), '4K \u00b7 SDR, from HDR10');
  assert.equal(pic({ size: '', height: 480, picture: null }), '480p \u00b7 SDR', 'a small picture, which the player\u2019s own line has no word for');
  assert.equal(I.film({ currentTime: 10, bufferedEnd: 400 })[1][1], '7 min', 'minutes once it is more than two');
  assert.equal(I.film({ currentTime: 10, bufferedEnd: 8 })[1][1], '0 s', 'never less than nothing');
  assert.equal(I.film({ download: { rate: 940000, sources: 1 } })[3][1], '0.9 MB/s \u00b7 1 source');
});

test('what the TV does not have is a dash, and a film that is not being downloaded has no Download row', () => {
  assert.deepEqual(I.film({}), [['Picture', '\u2014'], ['Ready ahead', '\u2014'], ['Dropped frames', '\u2014']]);
  assert.deepEqual(I.film({ size: '1080p', height: 0, currentTime: NaN, bufferedEnd: 5, dropped: 2, total: null }).map((r) => r[1]), ['1080p \u00b7 SDR', '\u2014', '\u2014']);
  assert.deepEqual(I.film(), I.film({}));
});

test('home: which Mac, what the TV says it can play, the versions it knows', () => {
  const caps = { uhd: true, hevc: 'probably', h264: 'probably', ac3: 'maybe', eac3: '' };
  assert.deepEqual(I.home({ mac: 'Living Room Mac', caps, tvApp: '0.8.0', macApp: '2.0.0-rc.23' }),
    { sub: 'Connected to Living Room Mac', rows: [['TV can play', '4K \u00b7 HEVC \u00b7 Dolby Digital'], ['TV app', '0.8.0'], ['Spritz on the Mac', '2.0.0-rc.23']] });
  assert.deepEqual(I.home({}), { sub: 'Connected', rows: [] }, 'nothing known, nothing said');
  assert.deepEqual(I.home({ mac: '', caps: { uhd: null, hevc: 'no', h264: 'no' }, tvApp: null, macApp: '2.0.0' }).rows, [['Spritz on the Mac', '2.0.0']]);
});

test('what the TV can play: its screen, the newest picture format it takes, Dolby sound', () => {
  assert.equal(I.canPlay({ uhd: true, hevc: 'probably', h264: 'probably', eac3: 'probably', ac3: 'probably' }), '4K \u00b7 HEVC \u00b7 Dolby Digital');
  assert.equal(I.canPlay({ uhd: false, hevc: 'no', h264: 'maybe', eac3: 'no', ac3: 'no' }), 'HD \u00b7 H.264');
  assert.equal(I.canPlay({ uhd: null, hevc: 'maybe', eac3: 'maybe' }), 'HEVC \u00b7 Dolby Digital', 'a TV that did not say how big its screen is');
  assert.equal(I.canPlay({ uhd: 'true', hevc: '', h264: '' }), '', 'only a plain yes or no counts');
  assert.equal(I.canPlay(null), '');
});

test('a version is shown only if it reads as one', () => {
  assert.deepEqual(['2.0.0-rc.23', '0.8.0', '2.0.0+build.2'].map(I.version), ['2.0.0-rc.23', '0.8.0', '2.0.0+build.2']);
  assert.deepEqual(['', ' 2.0.0', '<b>2</b>', 'x'.repeat(33), '-1', null, undefined, 7, {}].map(I.version), Array(9).fill(null));
});

test('Settings in a film ends with Info, under a line', () => {
  const rows = S.rows({ subtitle: 'English', subtitles: 2, audio: 'English', audios: 1, episode: 'E2', info: true });
  assert.deepEqual(rows.map((r) => [r.id, r.open, !!r.rule]), [['subtitle', true, false], ['audio', false, false], ['episodes', true, false], ['info', true, true]]);
  assert.deepEqual(S.rows({ subtitles: 0 }).map((r) => r.id), ['subtitle'], 'a page without info.js has no such row');
});

// A film with numbers behind it. The stand-in player says what a real one would.
function playing({ torrent = true } = {}) {
  const t = tv(); film(t); t.tick(300);
  Object.assign(t.v, { videoWidth: 1920, videoHeight: 1080, currentTime: 100, buffered: { length: 1, start: () => 0, end: () => 148 }, getVideoPlaybackQuality: () => ({ droppedVideoFrames: 3, totalVideoFrames: 37680 }) });
  if (torrent) t.msg({ type: 'download', mediaId: 'm1', rate: 4200000, sources: 18 });
  const doc = t.w.document, open = () => ['set-panel', 'info-panel', 'track-panel', 'ep-panel'].filter((id) => !t.el(id).hidden);
  return Object.assign(t, { open, at: () => { const f = doc.activeElement; return !f || f === doc.body ? null : f.id || text(f); },
    rows: () => t.el('info-rows').children.map((r) => r.children.map(text)),
    then(...keys) { keys.forEach((k) => { t.tick(1100); t.press(k); }); },
    // Settings, by the remote: up to the icons, along to the last one, OK.
    settings() { t.press('UP'); t.press('RIGHT'); t.press('RIGHT'); t.press('RIGHT'); assert.equal(t.at(), 'settings-choice'); t.press('OK'); } });
}

test('in a film: Info is the last row of Settings, and shows what the TV has', () => {
  const t = playing(); t.settings();
  assert.deepEqual(t.el('set-options').children.map(text), ['SubtitlesEnglish', 'AudioEnglish', 'EpisodesE1', '', 'Info']);
  t.press('UP'); assert.equal(t.at(), 'Info', 'the arrows reach it');
  t.press('OK');
  assert.deepEqual(t.open(), ['info-panel']);
  assert.deepEqual(t.rows(), [['Picture', '1080p \u00b7 SDR'], ['Ready ahead', '48 s'], ['Dropped frames', '3 of 37 680'], ['Download', '4.2 MB/s \u00b7 18 sources']]);
  assert.equal(t.at(), 'info-back');
  assert.match(t.el('settings-choice').className, /\bopen\b/, 'the dots stay marked');
  assert.ok(String(t.el('stage').className).split(' ').includes('has-card'), 'subtitles move out from under it, as for any panel');
  assert.deepEqual(t.sent.filter((x) => !/^(position|state|activity)$/.test(x[0])), [], 'the Mac is asked nothing');
});

test('it is read anew each second while it is up, and the controls stay up with it', () => {
  const t = playing(); t.settings(); t.press('UP'); t.press('OK');
  t.v.currentTime = 110; t.v.getVideoPlaybackQuality = () => ({ droppedVideoFrames: 5, totalVideoFrames: 37930 });
  t.msg({ type: 'download', mediaId: 'm1', rate: 900000, sources: 2 });
  t.tick(1000);
  assert.deepEqual(t.rows().map((r) => r[1]), ['1080p \u00b7 SDR', '38 s', '5 of 37 930', '0.9 MB/s \u00b7 2 sources']);
  t.tick(20000);
  assert.deepEqual(t.open(), ['info-panel']); assert.match(t.el('ui').className, /\bshow\b/, 'a panel is not hidden after five seconds');
});

test('a film that is not being downloaded has no Download row; before the picture is known, dashes', () => {
  const t = playing({ torrent: false }); t.settings(); t.press('UP'); t.press('OK');
  assert.deepEqual(t.rows().map((r) => r[0]), ['Picture', 'Ready ahead', 'Dropped frames']);
  const u = tv(); film(u); u.tick(300); u.run('openInfo()');
  assert.deepEqual(u.el('info-rows').children.map((r) => r.children.map(text)), [['Picture', '\u2014'], ['Ready ahead', '\u2014'], ['Dropped frames', '\u2014']]);
});

test('Back, or OK on its button, returns to Settings on Info; then the dots, then the film', () => {
  for (const key of ['BACK', 'OK']) {
    const t = playing(); t.settings(); t.press('UP'); t.press('OK');
    t.press('LEFT'); t.press('DOWN'); assert.deepEqual([t.open(), t.at()], [['info-panel'], 'info-back'], 'the arrows have nowhere to go');
    assert.equal(t.v.currentTime, 100, 'and do not move the film');
    t.then(key); assert.deepEqual([t.open(), t.at()], [['set-panel'], 'Info'], key);
    t.then('BACK'); assert.deepEqual([t.open(), t.at()], [[], 'settings-choice']);
    assert.equal(t.run('media.id'), 'm1');
  }
});

test('OK held on Info opens it and no more; held on its button it closes it and no more', () => {
  const t = playing(); t.settings(); t.press('UP');
  t.press('OK'); for (const ms of [500, 60, 60, 60]) { t.tick(ms); t.press('OK'); }
  assert.deepEqual(t.open(), ['info-panel']);
  t.tick(1100); t.press('OK'); for (const ms of [500, 60, 60, 60]) { t.tick(ms); t.press('OK'); }
  assert.deepEqual(t.open(), ['set-panel']);
});

test('the panel goes with the film, and stops reading', () => {
  const t = playing(); t.settings(); t.press('UP'); t.press('OK');
  t.run('stop()');
  assert.deepEqual(t.open(), []);
  let reads = 0; t.v.getVideoPlaybackQuality = () => { reads++; return null; };
  t.tick(5000); assert.equal(reads, 0);
  const u = playing(); u.settings(); u.press('UP'); u.press('OK'); u.then('BACK');
  u.v.getVideoPlaybackQuality = () => { reads++; return null; }; u.tick(5000); assert.equal(reads, 0, 'nor after Back');
});

test('the pointer: the Info row opens it, its button and the arrow by its title close it', () => {
  const t = playing(); t.run('openSettings()');
  t.el('set-options').children[4].click(); assert.deepEqual(t.open(), ['info-panel']);
  t.el('info-back').click(); assert.deepEqual(t.open(), ['set-panel']);
  t.el('set-options').children[4].click(); t.el('info-up').click(); assert.deepEqual(t.open(), ['set-panel']);
});

test('pressing 0 five times shows nothing any more: Info is the way in', () => {
  assert.doesNotMatch(html, /id="dbg"|#dbg\b|debug-overlay|debugTap|SpritzDebugOverlay/);
  assert.equal(fs.existsSync(path.join(__dirname, '../webos-receiver/debug-overlay.js')), false);
  assert.match(html, /<script src="info\.js"><\/script>/);
  const t = playing(), before = JSON.stringify(t.open());
  for (let i = 0; i < 5; i++) { t.press(48); t.tick(200); }
  assert.equal(JSON.stringify(t.open()), before); assert.equal(t.run('media.id'), 'm1');
});

test('Info is drawn with the page\u2019s own text sizes: a line is words on the left and a number on the right', () => {
  const css = html.slice(html.indexOf('<style>') + 7, html.indexOf('</style>')).replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /\.info \.v \{[^}]*display: flex;[^}]*justify-content: space-between;/);
  assert.match(css, /\.info \.v b \{[^}]*font-weight: 600;[^}]*font-variant-numeric: tabular-nums;/);
  for (const id of ['hinfo', 'info-panel']) assert.match(html, new RegExp('<div id="' + id + '" class="card info" hidden role="dialog"'), id);
});
