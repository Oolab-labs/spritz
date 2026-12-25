'use strict';
// The page was written for the Mac and says so: "this Mac", Finder, the Return key, "Cast / AirPlay", the Local Network
// permission. On Windows it says what is true there, from one list (src/renderer/platform-words.js). The Mac's words
// stay in the page as they were, and are what it says on the Mac and wherever it is not told where it runs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const W = require('../src/renderer/platform-words');
const hints = require('../src/renderer/route-hints');
const icons = require('../src/renderer/cast-icons');
const routes = require('../src/renderer/cast-routes');
const discovery = require('../src/renderer/discovery-status');

const dir = path.join(__dirname, '../src/renderer');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const SCRIPTS = ['renderer.js', 'route-hints.js', 'cast-icons.js', 'cast-routes.js', 'discovery-status.js', 'torrent-status.js', 'tv-request.js', 'pack-order.js'];
const PAGE = ['index.html', ...SCRIPTS].map(read).join('\n');
// What only the Mac has, or calls by that name. ("Return ·" is the key; to return to a PC is fine.)
const MAC_ONLY = /\bMac\b|macOS|Finder|AirPlay|System Settings|Local Network|Control Cent|AirPods|Return ·|⌘|\bCmd\b|\bOption\b/;
const pairs = Object.entries(W.WINDOWS);

test('each Mac text in the list is still what the page says, so a reworded one cannot lose its Windows wording unnoticed', () => {
  assert.ok(pairs.length >= 15, 'the list');
  for (const [mac] of pairs) {
    const escaped = mac.replace(/’/g, '\\u2019'); // one of them is written that way in renderer.js
    assert.ok(PAGE.includes(mac) || PAGE.includes(escaped), 'not in the page any more: ' + mac);
  }
});

test('on Windows each is said in words that are true there: no Mac, Finder, AirPlay, Return or Local Network left in it', () => {
  for (const [mac, win] of pairs) {
    assert.equal(W.say(mac, 'win32'), win);
    assert.notEqual(win, mac);
    assert.match(mac, MAC_ONLY, 'nothing of the Mac in: ' + mac);
    assert.doesNotMatch(win, MAC_ONLY, win);
    assert.equal(/\s$/.test(win), /\s$/.test(mac), 'a text that is the start of a sentence keeps its space: ' + win);
  }
});

test('on the Mac, and where the platform is not known, every text is the Mac\'s, byte for byte', () => {
  for (const [mac] of pairs) for (const platform of ['darwin', '', undefined, 'linux']) assert.equal(W.say(mac, platform), mac);
  assert.equal(W.say('Stop Casting', 'win32'), 'Stop Casting', 'a text Windows says the same way is left alone');
  assert.equal(W.say('toString', 'win32'), 'toString', 'only the list, nothing it inherits');
});

test('the computer is "this PC" on Windows, and the file manager is File Explorer', () => {
  assert.equal(W.say('Return to Mac', 'win32'), 'Return to PC');
  assert.equal(W.say('Back on this Mac. ', 'win32'), 'Back on this PC. ');
  assert.equal(W.say('If your TV can’t find this Mac, type this address on the TV: ', 'win32'), 'If your TV can’t find this PC, type this address on the TV: ');
  assert.equal(W.say('Show the TV installer in Finder', 'win32'), 'Show the TV installer in File Explorer');
  assert.equal(W.say('Return · Esc', 'win32'), 'Enter · Esc', 'the key is Enter there');
});

test('a row of the cast menu and its tooltip name the PC; DLNA, which names neither, reads the same', () => {
  assert.equal(hints.routeDetail('chromecast', false, 'win32'), 'Google Cast · tracks on PC');
  assert.equal(hints.routeDetail('receiver', false, 'win32'), 'Spritz Receiver · tracks on PC or TV');
  assert.equal(hints.routeTooltip('chromecast', false, 'win32'), 'Google Cast: this PC converts the video. Change audio and subtitles here; a change restarts the stream.');
  for (const dual of [false, true]) {
    assert.equal(hints.routeDetail('dlna', dual, 'win32'), hints.routeDetail('dlna', dual, 'darwin'));
    assert.equal(hints.routeTooltip('dlna', dual, 'win32'), hints.routeTooltip('dlna', dual, 'darwin'));
  }
  assert.equal(hints.routeTooltip('receiver', false, 'win32'), hints.routeTooltip('receiver', false, 'darwin'));
  // The Mac's, as they were, with the platform given and without.
  for (const mac of [['darwin'], []]) {
    assert.equal(hints.routeDetail('chromecast', false, ...mac), 'Google Cast · tracks on Mac');
    assert.equal(hints.routeDetail('receiver', false, ...mac), 'Spritz Receiver · tracks on Mac or TV');
    assert.equal(hints.routeTooltip('chromecast', false, ...mac), 'Google Cast: the Mac converts the video. Change audio and subtitles here; a change restarts the stream.');
  }
  const input = { casts: [{ name: 'Den', host: '10.0.0.5' }], dlnas: [{ name: 'Den', location: 'http://10.0.0.5:9197/d.xml' }], failures: {}, now: 1 };
  const row = (platform) => routes.describeRoutes({ ...input, platform }).find((r) => r.kind === 'chromecast');
  assert.deepEqual([row('win32').detail, row('win32').tooltip], ['Google Cast · tracks on PC', hints.routeTooltip('chromecast', false, 'win32')]);
  assert.deepEqual([row('darwin').detail, row().detail], ['Google Cast · tracks on Mac', 'Google Cast · tracks on Mac']);
  for (const r of routes.describeRoutes({ ...input, platform: 'win32' })) assert.doesNotMatch(r.detail + ' ' + r.tooltip, MAC_ONLY, r.kind);
});

test('the one Cast button is named Cast on Windows, in every state; its icon is the same', () => {
  const states = [{}, { discovering: true }, { attention: true }, { error: true }, { engine: 'chromecast' }, { engine: 'dlna' }, { engine: 'receiver' }];
  for (const s of states) {
    const win = icons.toolbarState({ ...s, platform: 'win32' }), mac = icons.toolbarState({ ...s, platform: 'darwin' });
    assert.doesNotMatch(win.label, MAC_ONLY, win.name);
    assert.match(win.label, /^Cast|Cast$/, win.label);
    assert.deepEqual([win.name, win.svg], [mac.name, mac.svg]);
    assert.deepEqual(icons.toolbarState(s), mac, 'with no platform given: the Mac');
  }
  assert.deepEqual(['idle', 'discovering', 'attention', 'error'].map((n) => icons.toolbarState({ discovering: n === 'discovering', attention: n === 'attention', error: n === 'error', platform: 'win32' }).label),
    ['Cast', 'Cast (searching for TVs)', 'A TV is waiting to pair. Cast', 'Cast: the last attempt failed']);
  assert.equal(icons.toolbarState({}).label, 'Cast or AirPlay');
});

test('refused network access: the Mac points at its Local Network permission, Windows at its firewall', () => {
  const refused = { phase: 'done', errors: { EACCES: 1 } };
  assert.equal(discovery.describe(refused, 'cast', 'win32'), 'Google Cast: network access refused. Allow Spritz on private networks in Windows Firewall, then retry.');
  assert.equal(discovery.describe(refused, 'dlna', 'win32'), 'DLNA: network access refused. Allow Spritz on private networks in Windows Firewall, then retry.');
  for (const mac of [['darwin'], []]) assert.equal(discovery.describe(refused, 'cast', ...mac), 'Google Cast: network access refused. Check Spritz’s Local Network permission, then retry.');
  // Every other line is the same on both.
  for (const state of [null, { phase: 'idle' }, { phase: 'searching' }, { phase: 'done', found: 2 }, { phase: 'done' }, { phase: 'done', nonRenderers: 1 }, { phase: 'done', cachedFailures: 1 }])
    for (const route of ['cast', 'dlna']) assert.equal(discovery.describe(state, route, 'win32'), discovery.describe(state, route, 'darwin'));
});

// A text added to the page tomorrow that names the Mac has to come with what Windows says instead.
test('no other text the page\'s scripts can show names the Mac, Finder or the Return key', () => {
  const ONLY_WITH_AIRPLAY = ['Choose a device · tracks on Mac']; // the AirPlay row, which Windows does not show
  const NAMES = ['return-mac']; // an icon's name, never shown
  const listed = new Set(pairs.map(([mac]) => mac));
  const found = [];
  for (const file of SCRIPTS) {
    const code = read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/.*$/gm, '$1'); // without its comments
    for (const m of code.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g)) {
      const text = (m[1] !== undefined ? m[1] : m[2]).replace(/\\u2019/g, '’').replace(/\\'/g, "'");
      if (/\bMac\b|Finder|Return ·|Local Network|System Settings/.test(text) && !listed.has(text) && !ONLY_WITH_AIRPLAY.includes(text) && !NAMES.includes(text)) found.push(file + ': ' + text);
    }
  }
  assert.deepEqual(found, []);
});

test('the list is loaded before the scripts that take their words from it', () => {
  const html = read('index.html'), at = (name) => html.indexOf('<script src="./' + name + '"></script>');
  assert.ok(at('platform-words.js') > 0);
  for (const user of ['route-hints.js', 'cast-routes.js', 'cast-icons.js', 'discovery-status.js', 'renderer.js']) assert.ok(at('platform-words.js') < at(user), user);
});
