'use strict';
// Settings from the TV's home screen (step 5 of the TV app plan; approved mockup tv-redesign/whole-app: `settings`,
// `infohome`). Until now there were no settings outside a film.
//
//   The dots sit in the top corner, where the player has them, while a Mac is connected and no film is up.
//   Up from the home screen's buttons reaches them; OK opens Settings, the panel the player has, in its place.
//   Only rows that do something today are in it: how subtitles look (kept on this TV, for every film), and Info.
//   Back goes up one level each time: Info or the sizes, Settings, the dots, the home screen's own button. Only from
//   there does Back leave the app, as before.
//   The panel goes when home does: the Mac is lost, a film starts, the TV has to pair.
//   Nothing here is said to the Mac.
//
// The whole TV page, run as written.
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { tv, film } = require('./helpers/tv-page');
const load = (f) => { try { return require('../webos-receiver/' + f); } catch (e) { return {}; } };
const H = load('home-settings');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const css = html.slice(html.indexOf('<style>') + 7, html.indexOf('</style>')).replace(/\/\*[\s\S]*?\*\//g, '');

const NOW = 1e6, one = (id, title, more) => Object.assign({ id, title, positionSec: 1560, durationSec: 2520, at: NOW }, more);
const A = one('a', 'Example Show · S01E05'), B = one('b', 'Big Buck Bunny', { positionSec: 180, durationSec: 600 });
const list = (first, ...more) => Object.assign({ type: 'lastwatched' }, first, more.length ? { more } : {});
const text = (n) => (n.textContent || '') + (n.children || []).map(text).join('');
const PANELS = ['hset', 'hstyle', 'hinfo'];

function home(m = list(A, B)) {
  const t = tv(); let closed = 0; t.w.close = () => { closed++; };
  t.run("macAnswers = true; localStorage.setItem('spritz.macName', 'Living Room Mac'); applyVersion({ version: '0.8.0' }); setConn(true, null)"); t.tick(3000);
  if (m) t.msg(m); t.sent.length = 0;
  const doc = t.w.document;
  return Object.assign(t, {
    dots: () => !t.el('home-more').hidden,
    open: () => PANELS.filter((id) => !t.el(id).hidden),
    // Where the remote is: a button's id, else a film in the row, else the words of the row it is on.
    at: () => { const f = doc.activeElement, i = t.el('rail').children.indexOf(f); return !f || f === doc.body ? null : i >= 0 ? 'tile ' + i : f.id || text(f); },
    rows: () => t.el('hset-options').children.map(text),
    closed: () => closed,
    // What the Mac was told, but for the sign of life every press of the remote sends (remote-activity.js).
    told: () => t.sent.filter((x) => x[0] !== 'activity').map((x) => x[0]),
    stored: () => t.w.localStorage.getItem('spritz.subtitleStyle'),
    // OK as the TV's engine does it: the page's own keys first, then the click of the button that has the focus.
    ok() { let used = false; const e = { keyCode: t.run('KEY.OK'), target: doc.activeElement, preventDefault() { used = true; }, stopPropagation() {} };
      doc.listeners.keydown.forEach((f) => f(e)); const b = doc.activeElement; if (!used && b && b.click) b.click(); },
    // The pointer: over a button it gives it the focus (and the button hears of it); a click reaches #home first.
    ptr(b) { doc.activeElement = b; if (b.onfocus) b.onfocus(); let used = false; (t.el('home').L.click || []).forEach((f) => f({ target: b, stopPropagation() { used = true; }, preventDefault() {} })); if (!used) b.click(); },
    // A press, let go: a second OK within a second of one that opened something is the same press held (see keyDone).
    then(...keys) { keys.forEach((k) => { t.tick(1100); if (k === 'OK') t.ok(); else t.press(k); }); }
  });
}
const settings = (m) => { const t = home(m); t.then('UP', 'OK'); return t; };

test('the dots are there while a Mac is connected and no film is up, and nowhere else', () => {
  const t = tv(); t.run('paintCarry()');
  assert.equal(t.el('home-more').hidden, false, 'connected: also with nothing to resume');
  const h = home();
  assert.equal(h.dots(), true);
  assert.match(html, /<button id="home-more" type="button" aria-label="Settings" hidden>/, 'not before the page knows where it is');
  h.run("setConn(false, 'Reconnecting\u2026')"); assert.equal(h.dots(), false, 'no Mac');
  h.run('setConn(true, null)'); h.tick(3000); assert.equal(h.dots(), true);
  h.run("authed = false; showPairing('Pairing needed')"); assert.equal(h.dots(), false, 'pairing');
  h.run('authed = true; hidePairing()'); assert.equal(h.dots(), true);
  h.run("refusal = 'This Mac could not prove it is the Spritz this TV is paired with'; setConn(false, refusal)"); assert.equal(h.dots(), false, 'a refusal');
  h.run('refusal = null; setConn(true, null)'); h.tick(3000);
  h.run('showFind()'); assert.equal(h.dots(), false, 'the search screen'); h.run('hideFind()'); assert.equal(h.dots(), true);
  film(h); assert.equal(h.dots(), false, 'a film');
  h.run('stop()'); assert.equal(h.dots(), true);
});

test('Up from the buttons reaches the dots; Down, or Back, returns to the first button; Back there still leaves the app', () => {
  const t = home();
  assert.equal(t.at(), 'carry-resume');
  t.press('RIGHT'); t.press('UP'); assert.equal(t.at(), 'home-more', 'from any of the buttons');
  t.press('LEFT'); t.press('RIGHT'); t.press('UP'); assert.equal(t.at(), 'home-more', 'the arrows stay on it');
  t.press('DOWN'); assert.equal(t.at(), 'carry-resume');
  t.press('DOWN'); assert.equal(t.at(), 'tile 0'); t.press('UP'); assert.equal(t.at(), 'carry-resume', 'from the row, Up is the buttons, as before');
  t.press('UP'); assert.equal(t.at(), 'home-more');
  t.press('BACK'); assert.deepEqual([t.at(), t.closed()], ['carry-resume', 0], 'one level, not out of the app');
  t.press('BACK'); assert.equal(t.closed(), 1, 'from the home screen itself Back leaves, as before');
  assert.deepEqual(t.told(), [], 'the Mac hears nothing of it');
});

test('Back pressed again and again goes up a level each time: Info, Settings, the dots, the home screen, and only then out', () => {
  const t = home(); t.then('UP', 'OK', 'DOWN', 'OK'); assert.deepEqual(t.open(), ['hinfo']);
  const seen = []; for (let i = 0; i < 4; i++) { t.tick(150); t.press('BACK'); seen.push([t.open().join(), t.at(), t.closed()]); }
  assert.deepEqual(seen, [['hset', 'Info', 0], ['', 'home-more', 0], ['', 'carry-resume', 0], ['', 'carry-resume', 1]]);
});

test('OK on the dots opens Settings: how subtitles look, a line, Info', () => {
  const t = home(); t.press('UP'); t.ok();
  assert.deepEqual(t.open(), ['hset']);
  assert.deepEqual(t.rows(), ['SubtitlesMedium', '', 'Info'], 'only rows that do something today');
  assert.equal(t.at(), 'SubtitlesMedium', 'on the first row');
  assert.equal(t.el('home-more').className, 'open', 'the dots are marked, as an icon of the player is');
  assert.equal(t.el('rail').hidden, true, 'the row of films makes way, as it does for Episodes');
  assert.equal(t.el('carry').hidden, false, 'the film stays beside it');
  assert.equal(t.el('carry-btns').style.pointerEvents, 'none', 'its buttons are not what the panel is about');
  t.press('UP'); assert.equal(t.at(), 'SubtitlesMedium', 'the list stops at its ends');
  t.press('DOWN'); assert.equal(t.at(), 'Info'); t.press('DOWN'); assert.equal(t.at(), 'Info');
  t.press('LEFT'); t.press('RIGHT'); assert.deepEqual([t.at(), t.open()], ['Info', ['hset']]);
  assert.deepEqual(t.told(), []);
});

test('OK held on the dots opens Settings and no more', () => {
  const t = home(); t.press('UP'); t.ok();
  for (const ms of [500, 60, 60, 60]) { t.tick(ms); t.ok(); }
  assert.deepEqual(t.open(), ['hset']);
});

test('Back closes Settings to the dots, and the home screen is as it was', () => {
  const t = settings();
  t.press('BACK');
  assert.deepEqual([t.open(), t.at(), t.el('home-more').className], [[], 'home-more', '']);
  assert.equal(t.el('rail').hidden, false); assert.equal(t.el('carry-btns').style.pointerEvents, '');
  t.then('DOWN'); assert.equal(t.at(), 'carry-resume'); t.ok();
  assert.deepEqual(t.told(), ['carryon'], 'and Resume resumes');
});

test('Subtitles: the sizes and colours the player has; OK keeps one for every film, Back undoes', () => {
  const t = settings(); t.then('OK');
  assert.deepEqual(t.open(), ['hstyle']);
  assert.deepEqual([t.el('hstyle-size-name').textContent, t.el('hstyle-preset-name').textContent], ['Medium', 'White on black']);
  assert.deepEqual([t.el('hstyle-sizes').children.length, t.el('hstyle-presets').children.length], [5, 4]);
  assert.equal(t.el('hstyle-sizes').children[2].className, 'on', 'the one in use is ticked');
  assert.equal(t.w.document.activeElement, t.el('hstyle-sizes').children[2], 'and the remote starts on it');
  t.press('RIGHT'); assert.equal(t.el('hstyle-size-name').textContent, 'Large');
  assert.equal(t.stored(), null, 'moving keeps nothing');
  t.press('BACK'); assert.deepEqual([t.open(), t.at()], [['hset'], 'SubtitlesMedium'], 'Back: one level, on the row it came from, nothing changed');
  t.then('OK', 'RIGHT', 'RIGHT', 'RIGHT', 'RIGHT'); assert.equal(t.el('hstyle-size-name').textContent, 'Largest', 'the row stops at its end');
  t.then('LEFT', 'OK');
  assert.deepEqual(JSON.parse(t.stored()), { size: 3, preset: 0 });
  assert.match(t.el('cue-style').textContent, /font-size:68px/, 'the next film has it');
  assert.equal(t.el('hstyle-sizes').children[3].className, 'on'); assert.deepEqual(t.open(), ['hstyle'], 'it stays up, as in the player');
  t.then('DOWN', 'RIGHT'); assert.equal(t.el('hstyle-preset-name').textContent, 'Black on grey');
  assert.equal(t.el('hstyle-size-name').textContent, 'Large', 'the size kept');
  t.then('OK'); assert.deepEqual(JSON.parse(t.stored()), { size: 3, preset: 1 });
  t.then('BACK'); assert.deepEqual([t.open(), t.at()], [['hset'], 'SubtitlesLarge'], 'Settings says the size in use now');
  assert.deepEqual(t.told(), [], 'kept on this TV: the Mac is not told');
});

test('Info: which Mac, what this TV says it can play, and both versions', () => {
  const t = home();
  t.v.canPlayType = (type) => (/hvc1|avc1|ac-3|ec-3|mp4a|mpegurl/.test(type) ? 'probably' : '');
  t.run("receiverUhd = true; localStorage.setItem('spritz.receiverToken', 'k'); SpritzReceiverTrust.verifyController = function () { return true; }");
  t.msg({ type: 'auth.ok', proof: 'p', macName: 'Living Room Mac', answers: true, app: '2.0.0-rc.23', tvApp: '0.9.0' }); t.tick(3000); t.msg(list(A, B)); t.sent.length = 0;
  t.then('UP', 'OK', 'DOWN', 'OK');
  assert.deepEqual(t.open(), ['hinfo']);
  assert.equal(t.el('hinfo-sub').textContent, 'Connected to Living Room Mac');
  assert.deepEqual(t.el('hinfo-rows').children.map((r) => r.children.map(text)), [['TV can play', '4K · HEVC · Dolby Digital'], ['TV app', '0.8.0'], ['Spritz on the Mac', '2.0.0-rc.23']]);
  assert.equal(t.at(), 'hinfo-back', 'the remote is on its one button');
  t.press('DOWN'); t.press('LEFT'); assert.deepEqual([t.open(), t.at()], [['hinfo'], 'hinfo-back']);
  t.then('OK'); assert.deepEqual([t.open(), t.at()], [['hset'], 'Info'], 'OK on Back: Settings, on the row it came from');
  t.then('OK'); assert.deepEqual(t.open(), ['hinfo']); t.then('BACK'); assert.deepEqual([t.open(), t.at()], [['hset'], 'Info'], 'and so does Back');
  assert.deepEqual(t.told(), [], 'the Mac is asked nothing: these are numbers the TV has');
});

test('Info shows only what the TV has: a Spritz that gave no version gets no row, and nothing is guessed', () => {
  const t = settings(); t.then('DOWN', 'OK');   // the helper's Mac never said which Spritz it is; this stand-in TV plays nothing
  assert.deepEqual(t.el('hinfo-rows').children.map((r) => r.children.map(text)), [['TV app', '0.8.0']]);
  const u = home(); u.run("applyVersion(null); localStorage.removeItem('spritz.macName'); setConn(true, null)"); u.then('UP', 'OK', 'DOWN', 'OK');
  assert.equal(u.el('hinfo-sub').textContent, 'Connected');
  assert.deepEqual(u.el('hinfo-rows').children, []);
});

test('a version from the Mac is shown only if it reads as one', () => {
  const t = home();
  t.run("localStorage.setItem('spritz.receiverToken', 'k'); SpritzReceiverTrust.verifyController = function () { return true; }");
  for (const bad of ['<b>2</b>', 'x'.repeat(40), '', 7, null, { toString: () => '2.0.0' }, ' 2.0.0']) {
    t.msg({ type: 'auth.ok', proof: 'p', app: bad }); t.tick(3000);
    assert.equal(t.run('macApp'), null, String(bad));
  }
  t.msg({ type: 'auth.ok', proof: 'p', app: '2.0.0-rc.23' }); assert.equal(t.run('macApp'), '2.0.0-rc.23');
  t.msg({ type: 'auth.ok', proof: 'p' }); assert.equal(t.run('macApp'), null, 'another Spritz, an older one: not the last one\u2019s version');
});

test('the panel goes when home does: the Mac is lost, a film starts, the TV has to pair', () => {
  for (const [why, go] of [['no Mac', (t) => t.run("setConn(false, 'Reconnecting\u2026')")], ['a film', (t) => film(t)], ['pairing', (t) => t.run("authed = false; showPairing('Pairing needed')")]]) {
    for (const keys of [[], ['OK'], ['DOWN', 'OK']]) {
      const t = settings(); t.then(...keys); go(t);
      assert.deepEqual([t.open(), t.dots(), t.el('home-more').className], [[], false, ''], why + ' ' + keys.join(' '));
      assert.equal(t.run('homeSettings.up()'), false);
    }
  }
  const t = settings(); film(t); t.run('stop()'); t.tick(3000); t.msg(list(A, B));
  assert.deepEqual([t.open(), t.dots(), t.at()], [[], true, 'carry-resume'], 'after the film: home, closed, on Resume');
  assert.equal(t.el('rail').hidden, false);
});

test('a film arriving under the panel is not steered by keys meant for the panel', () => {
  const t = settings(); film(t); t.sent.length = 0;
  t.press('DOWN'); t.press('BACK');
  assert.deepEqual(t.open(), []); assert.equal(t.run('media.id'), 'm1');
});

test('the Mac sending its list again does not take the remote from the dots or the panel', () => {
  const t = home(); t.press('UP'); t.msg(list(B, A)); assert.equal(t.at(), 'home-more');
  t.ok(); t.msg(list(A, B)); assert.deepEqual([t.at(), t.open(), t.el('rail').hidden], ['SubtitlesMedium', ['hset'], true]);
  t.then('DOWN'); t.msg(list(B)); t.tick(20000); assert.deepEqual([t.at(), t.open()], ['Info', ['hset']]);
});

test('while a film is opening, Back in Settings closes Settings: it does not give the film up', () => {
  const t = home(); t.ok(); assert.deepEqual(t.told(), ['carryon']);
  t.then('UP'); assert.equal(t.at(), 'home-more'); t.then('OK'); assert.deepEqual(t.open(), ['hset']);
  t.then('BACK'); assert.deepEqual([t.open(), t.at()], [[], 'home-more']);
  assert.deepEqual(t.told(), ['carryon'], 'no cancel');
  t.then('BACK'); assert.equal(t.at(), 'carry-cancel', 'down to the screen\u2019s own button');
  assert.deepEqual(t.told(), ['carryon']);
});

test('with nothing to resume the dots are the only thing to reach: Up takes them, Down lets go', () => {
  const t = home(null);
  assert.deepEqual([t.dots(), t.at()], [true, null]);
  t.press('UP'); assert.equal(t.at(), 'home-more');
  t.ok(); assert.deepEqual(t.open(), ['hset']); t.then('BACK', 'DOWN');
  assert.deepEqual([t.open(), t.at()], [[], null]);
  assert.equal(t.el('hint').textContent, 'Ready to play');
});

test('the Episodes list keeps the remote: Up there is the list\u2019s, not the dots\u2019', () => {
  const eps = { now: 1, show: 'Example Show', season: 'Season 1', items: [1, 2, 3].map((n) => ({ n, label: 'Episode ' + n })) };
  const t = home(list(one('a', 'Example Show · S01E02', { episodes: eps }), B));
  t.press('RIGHT'); t.press('RIGHT'); t.ok(); assert.equal(t.el('eplist').hidden, false);
  t.then('UP'); assert.notEqual(t.at(), 'home-more'); assert.equal(t.el('eplist').hidden, false);
});

test('one panel at a time: the dots clicked while the Episodes list is up close the list', () => {
  const eps = { now: 1, show: 'Example Show', season: 'Season 1', items: [1, 2, 3].map((n) => ({ n, label: 'Episode ' + n })) };
  const t = home(list(one('a', 'Example Show · S01E02', { episodes: eps }), B));
  t.press('RIGHT'); t.press('RIGHT'); t.ok(); assert.equal(t.el('eplist').hidden, false);
  t.tick(1100); t.ptr(t.el('home-more'));                  // a click straight after the OK would be that same press
  assert.deepEqual([t.el('eplist').hidden, t.open(), t.at()], [true, ['hset'], 'SubtitlesMedium']);
  t.then('DOWN'); assert.equal(t.at(), 'Info', 'and the arrows are the panel\u2019s, not the list\u2019s');
  t.then('BACK', 'DOWN', 'RIGHT', 'RIGHT'); assert.equal(t.at(), 'carry-eps'); t.then('OK'); assert.deepEqual([t.el('eplist').hidden, t.open()], [false, []], 'the list opens again as before');
});

test('the pointer: the dots open and close it, a row opens its panel, Back on Info is a button', () => {
  const t = home();
  t.ptr(t.el('home-more')); assert.deepEqual(t.open(), ['hset']);
  t.ptr(t.el('hset-options').children[2]); assert.deepEqual(t.open(), ['hinfo']);
  t.ptr(t.el('hinfo-back')); assert.deepEqual(t.open(), ['hset']);
  t.ptr(t.el('hset-options').children[0]); assert.deepEqual(t.open(), ['hstyle']);
  t.ptr(t.el('hstyle-sizes').children[4]); assert.deepEqual(JSON.parse(t.stored()), { size: 4, preset: 0 }, 'a click on a size keeps it');
  t.ptr(t.el('home-more')); assert.deepEqual([t.open(), t.el('rail').hidden], [[], false], 'the dots close whatever is open');
});

test('OK does what the button under the pointer says: on the dots it closes the panel', () => {
  const t = settings(); t.then('DOWN');
  t.el('home-more').focus();                               // the pointer went over the dots
  t.then('OK'); assert.deepEqual([t.open(), t.at()], [[], 'home-more']);
});

test('the dots are the player\u2019s: the same circle, the same distance from the edge, in line with the Mac\u2019s name', () => {
  const rule = (sel) => { const m = css.match(new RegExp('(?:^|\\})\\s*' + sel.replace(/[.#:[\]()~]/g, '\\$&') + '\\s*\\{([^}]*)\\}')); return m ? m[1] : ''; };
  const get = (sel, p) => (rule(sel).match(new RegExp('(?:^|;)\\s*' + p + ':\\s*([^;]+)')) || [])[1];
  assert.equal(get('#home-more', 'right'), get('.icons', 'right'), 'as far from the edge as the player\u2019s icons');
  assert.deepEqual([get('#home-more', 'width'), get('#home-more', 'border-radius'), get('#home-more', 'background')], ['76px', '50%', 'transparent']);
  // The Mac's name is a 36 px line 98 px down; the mark beside "Spritz" is 56 px, 88 px down: both are centred 116 px down.
  assert.equal(get('#statusline', 'top'), '98px'); assert.equal(get('#statusline', 'line-height'), '36px');
  assert.equal(parseInt(get('#home-more', 'top'), 10) + 76 / 2, 98 + 36 / 2);
  // The name keeps room for them on every screen, so it does not move when they come: 76 for the dots, 24 between, 28 less to the edge.
  assert.equal(get('#statusline', 'right'), 'calc(var(--safe) + 72px)'); assert.equal(76 + 24 - 28, 72);
  assert.doesNotMatch(css, /#home-more[^{}]*~\s*#statusline/, 'no rule moves the name when the dots show');
  assert.equal(get('#home-more.open', 'background'), get('.icons button.open', 'background'));
  assert.ok(html.indexOf('id="home-more"') > html.indexOf('<div id="home"') && html.indexOf('id="home-more"') < html.indexOf('<div id="stage"'), 'part of the home screen: it goes when a film covers it');
});

test('the rows: Subtitles only where the TV can change them; Info always, under a line when it is not alone', () => {
  assert.deepEqual(H.rows({ size: 'Large' }), [{ id: 'subtitles', label: 'Subtitles', value: 'Large' }, { id: 'info', label: 'Info', value: '', rule: true }]);
  assert.deepEqual(H.rows({ size: '' }), [{ id: 'info', label: 'Info', value: '', rule: false }]);
  assert.deepEqual([H.move(0, -1, 2), H.move(0, 1, 2), H.move(1, 1, 2), H.move(5, 0, 2)], [0, 1, 1, 1]);
});
