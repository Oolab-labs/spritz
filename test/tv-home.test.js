'use strict';
// The TV's home screen (approved 2026-12-22, step 2): the film you stopped in, its buttons, and the others played on this
// TV in a row below. Moving along the row changes the words; OK plays. Opening changes only the line on top and the
// buttons. The whole page, run as written.
const { test } = require('node:test'), assert = require('node:assert/strict');
const { tv, film } = require('./helpers/tv-page'), C = require('../webos-receiver/carry-on');
const JPEG = (s) => 'data:image/jpeg;base64,' + Buffer.from(s).toString('base64');
const EPS = { now: 4, show: 'Example Show', season: 'Season 1', items: Array.from({ length: 12 }, (_, i) => ({ n: i + 1, label: 'Episode ' + (i + 1) })) };
const NOW = 1e6, one = (id, title, more) => Object.assign({ id, title, positionSec: 1560, durationSec: 2520, at: NOW }, more);
const A = one('a', 'Example Show · S01E05', { episodes: EPS }), B = one('b', 'Big Buck Bunny', { positionSec: 180, durationSec: 600 });
const D = one('d', 'Second Example · S02E07', { kind: 'next', finished: 'S02E06', positionSec: 0 });
const list = (first, ...more) => Object.assign({ type: 'lastwatched' }, first, more.length ? { more } : {});
const BUTTONS = ['carry-resume', 'carry-start', 'carry-eps', 'carry-remove', 'carry-again', 'carry-ok', 'carry-cancel'];

function home(m = list(A, B, D), answers = true) {
  const t = tv(); t.run(`macAnswers = ${answers}; localStorage.setItem('spritz.macName', 'Living Room Mac'); setConn(true, null)`); t.tick(3000);
  if (m) t.msg(m); t.sent.length = 0;
  return Object.assign(t, {
    says: () => (t.el('carry').hidden ? null : [t.el('carry-k').textContent, t.el('carry-name').textContent.replace(/\u200b/g, ''), t.el('carry-when').textContent]),
    buttons: () => BUTTONS.filter((b) => !t.el(b).hidden).map((b) => b.slice(6)),
    tiles: () => (t.el('rail').hidden ? [] : t.el('rail').children),
    at: () => { const f = t.w.document.activeElement, i = t.el('rail').children.indexOf(f); return i >= 0 ? 'tile ' + i : f && f.id; },
    // OK as the TV's engine does it: the page's own keys first, then the click of the button that has the focus.
    ok() { let used = false; const e = { keyCode: t.run('KEY.OK'), target: t.w.document.activeElement, preventDefault() { used = true; }, stopPropagation() {} };
      t.w.document.listeners.keydown.forEach((f) => f(e)); const b = t.w.document.activeElement; if (!used && b && b.click) b.click(); },
    // The pointer: pressing a button gives it the focus, pressing anything else takes it away; #home hears the click first.
    ptr(b) { t.w.document.activeElement = b || t.w.document.body; let used = false; const e = { target: b, stopPropagation() { used = true; }, preventDefault() {} };
      (t.el('home').L.click || []).forEach((f) => f(e)); if (!used && b) b.click(); },
    answer: (reason, state = 'refused') => t.msg({ type: 'answer', request: 'carryon', state, reason, req: t.sent.filter((x) => x[0] === 'carryon').at(-1)[1].req }),
    asked: () => t.sent.filter(([type]) => type === 'carryon' || type === 'cancel').map(([type, f]) => { const c = JSON.parse(JSON.stringify(f)); if (type === 'carryon') delete c.req; return [type, c]; })
  });
}

test('the words: when you stopped, and what is left', () => {
  const at = Date.UTC(2026, 11, 22, 18), day = 864e5, v = (o) => { const x = C.view(Object.assign({ title: 'F', positionSec: 1560, durationSec: 2520, at }, o), at); return [x.kicker, x.left]; };
  assert.deepEqual(v({}), ['You stopped here today', '16 min left']);
  assert.deepEqual(v({ at: at - day, positionSec: 100, durationSec: 5620 }), ['You stopped here yesterday', '1 hr 32 min left']);
  assert.match(v({ at: at - 3 * day })[0], /^You stopped here on (Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day$/);
  assert.equal(v({ at: at - 9 * day })[0], 'You stopped here 9 days ago');
  assert.equal(v({ positionSec: 2500 })[1], 'Less than a minute left');
  assert.equal(v({ positionSec: 0, durationSec: 7200 })[1], '2 hr left');
  assert.deepEqual(v({ kind: 'next', finished: 'S02E06' }), ['Up next', 'You finished S02E06 today']);
});

test('home opens on Resume of the last film, with the others below', () => {
  const t = home();
  assert.deepEqual(t.says(), ['You stopped here today', 'Example Show · S01E05', '16 min left']);
  assert.deepEqual([t.buttons(), t.at()], [['resume', 'start', 'eps', 'remove'], 'carry-resume']);
  assert.equal(t.tiles().length, 3); assert.equal(t.el('statusbox').style.visibility, 'hidden', 'no Ready to play beside it');
  t.run('setConn(true, null)'); assert.equal(t.el('conn').textContent, 'Living Room Mac');
  t.ok(); assert.deepEqual(t.asked(), [['carryon', { from: 'resume', id: 'a' }]]);
});

test('moving along the row changes the words, and OK plays that one', () => {
  const t = home(); t.press('DOWN'); assert.equal(t.at(), 'tile 0');
  t.press('RIGHT'); assert.deepEqual([t.at(), t.says(), t.buttons()], ['tile 1', ['You stopped here today', 'Big Buck Bunny', '7 min left'], ['resume', 'start', 'remove']]);
  t.press('RIGHT'); assert.deepEqual(t.says(), ['Up next', 'Second Example · S02E07', 'You finished S02E06 today']);
  assert.deepEqual([t.el('carry-resume').textContent, t.buttons()], ['Play', ['resume', 'remove']]);
  t.press('RIGHT'); assert.equal(t.at(), 'tile 2', 'the row ends here'); t.press('LEFT'); t.ok();
  assert.deepEqual(t.asked(), [['carryon', { from: 'resume', id: 'b' }]]);
});

test('Up from the row is the buttons of the film you are on; Down is back to it', () => {
  const t = home(); t.press('DOWN'); t.press('RIGHT'); t.press('UP'); assert.equal(t.at(), 'carry-resume');
  t.press('RIGHT'); assert.equal(t.at(), 'carry-start'); t.press('DOWN'); assert.equal(t.at(), 'tile 1'); t.press('UP'); t.press('RIGHT'); t.ok();
  assert.deepEqual(t.asked(), [['carryon', { from: 'start', id: 'b' }]]);
});

test('a row longer than the screen follows you, and comes back', () => {
  const t = home(list(...'abcdefgh'.split('').map((x) => one(x, 'Film ' + x)))), shift = () => t.el('rail').style.transform || 'none';
  t.press('DOWN'); for (let i = 0; i < 5; i++) t.press('RIGHT'); assert.match(shift(), /none|translateX\(0px\)/, 'six fit');
  t.press('RIGHT'); assert.equal(shift(), 'translateX(-280px)'); t.press('RIGHT'); assert.equal(shift(), 'translateX(-560px)');
  for (let i = 0; i < 5; i++) t.press('LEFT'); assert.equal(shift(), 'translateX(-560px)', 'still in view'); t.press('LEFT'); assert.equal(shift(), 'translateX(-280px)');
});

test('opening: the top line and the buttons change, nothing else, and Cancel is there at once', () => {
  const t = home(); t.ok();
  assert.deepEqual(t.says(), ['Opening on your Mac…', 'Example Show · S01E05', '16 min left']); assert.deepEqual([t.buttons(), t.at()], [['cancel'], 'carry-cancel']);
  assert.equal(t.el('carry-p').hidden, false); assert.equal(t.tiles().length, 3, 'the row stays, dimmed'); assert.match(t.el('rail').className, /dim/);
  t.press('DOWN'); assert.equal(t.at(), 'carry-cancel', 'and cannot be reached');
  t.tick(15100); assert.deepEqual(t.says(), ['Still opening on your Mac…', 'Example Show · S01E05', 'Slow downloads can take a minute or more']);
  t.ok(); assert.equal(t.asked().at(-1)[0], 'cancel'); assert.deepEqual([t.says()[0], t.at()], ['You stopped here today', 'carry-resume']); assert.doesNotMatch(t.el('rail').className, /dim/);
});

test('OK held on Resume, or pressed twice, does not cancel; held on Cancel does not resume', () => {
  for (const gaps of [[250], [400, 60, 60, 60, 60]]) {
    const t = home(); t.ok(); gaps.forEach((ms) => { t.tick(ms); t.ok(); }); assert.deepEqual(t.asked().map((x) => x[0]), ['carryon']);
    t.tick(1500); t.ok(); gaps.forEach((ms) => { t.tick(ms); t.ok(); }); assert.deepEqual(t.asked().map((x) => x[0]), ['carryon', 'cancel']);
  }
});

test('a film that has left the Mac says so, and OK goes on to the others', () => {
  const t = home(); t.press('DOWN'); t.press('RIGHT'); t.ok(); const req = t.sent.at(-1)[1].req;
  t.msg({ type: 'answer', request: 'carryon', state: 'refused', reason: 'gone', req }); t.msg(list(A, D));
  assert.deepEqual([t.says().slice(0, 2), t.buttons(), t.at()], [['It’s no longer on your Mac', 'Big Buck Bunny'], ['ok'], 'carry-ok']);
  t.tick(1500); t.ok(); assert.deepEqual([t.says()[1], t.at()], ['Example Show · S01E05', 'carry-resume']); assert.equal(t.tiles().length, 2);
});

test('refused: why, Try again and Episodes; the row still works', () => {
  const t = home(); t.ok(); const req = t.sent.at(-1)[1].req; t.msg({ type: 'answer', request: 'carryon', state: 'refused', reason: 'playing', req });
  assert.deepEqual([t.says(), t.buttons(), t.at()], [['Your Mac is playing something else', 'Example Show · S01E05', 'Stop it there, then try again'], ['eps', 'again'], 'carry-again']);
  t.press('DOWN'); t.press('RIGHT'); assert.deepEqual([t.says()[0], t.buttons()], ['You stopped here today', ['resume', 'start', 'remove']]);
});

test('Remove takes it off at once, once, and lands on Resume of the next', () => {
  const t = home(); for (let i = 0; i < 3; i++) t.press('RIGHT'); assert.equal(t.at(), 'carry-remove');
  t.ok(); for (const ms of [400, 60, 60]) { t.tick(ms); t.ok(); }
  assert.deepEqual(t.asked(), [['carryon', { from: 'remove', id: 'a' }]]); assert.deepEqual([t.says()[1], t.at(), t.tiles().length], ['Big Buck Bunny', 'carry-resume', 2]);
  const last = home(list(B)); last.press('RIGHT'); last.press('RIGHT'); last.ok(); assert.equal(last.says(), null);
  assert.deepEqual([last.el('statusbox').style.visibility, last.el('hint').textContent, last.el('lede').textContent], ['', 'Ready to play', 'Choose something in Spritz on your Mac.']);
});

test('a new list from the Mac leaves you where you are; a film that is gone from it leaves you on the first', () => {
  const t = home(); t.press('DOWN'); t.press('RIGHT'); t.msg(list(D, A, B)); assert.deepEqual([t.at(), t.says()[1]], ['tile 2', 'Big Buck Bunny']);
  t.msg(list(D, A)); assert.deepEqual([t.at(), t.says()[1]], ['tile 0', 'Second Example · S02E07']);
  t.press('UP'); t.press('RIGHT'); t.msg(list(D, A)); assert.equal(t.at(), 'carry-remove', 'the button keeps the focus too');
});

test('pictures come one by one, by their id, and only as a picture', () => {
  const t = home(list(Object.assign({ frame: JPEG('one') }, A), B)), pic = (i) => t.tiles()[i].style.backgroundImage || '';
  assert.match(pic(0), /^url\("data:image\/jpeg;base64,/); assert.equal(pic(1), '');
  for (const bad of [{ id: 'zz', frame: JPEG('x') }, { id: 'b', frame: 'http://x/a.jpg' }, { id: 'b', frame: JPEG('x') + '"),url("http://x' }, { id: '__proto__', frame: JPEG('x') }]) { t.msg({ type: 'lastframe', ...bad }); assert.equal(pic(1), ''); }
  t.msg({ type: 'lastframe', id: 'b', frame: JPEG('two') }); assert.ok(pic(1).includes(JPEG('two')));
  t.msg(list(B, A)); assert.ok(pic(0).includes(JPEG('two')), 'kept while the new ones are on their way');
});

test('a tile says which film it is when there is no picture', () => {
  const t = home(), word = (i) => t.tiles()[i].children.map((c) => c.textContent).join('').replace(/\u200b/g, '');
  assert.deepEqual([0, 1, 2].map(word), ['S01E05', 'Big Buck Bunny', 'S02E07']);
  t.msg(list(Object.assign({ frame: JPEG('one') }, A), B, D)); assert.equal(word(0), '');
});

test('Episodes opens the panel the player has, on the one you stopped in', () => {
  const t = home(); t.press('RIGHT'); t.press('RIGHT'); t.ok(); assert.equal(t.el('eplist').hidden, false);
  assert.deepEqual([t.el('eplist-head').textContent, t.el('eplist-options').children.length, t.el('rail').hidden], ['Example Show · Season 1', 12, true]);
  const row = t.w.document.activeElement; assert.deepEqual(row.children.map((c) => c.textContent), ['✓', 'Episode 5', '16 min left']);
  assert.notEqual(t.says(), null, 'the film stays beside it'); t.press('BACK'); assert.deepEqual([t.el('eplist').hidden, t.at(), t.tiles().length], [true, 'carry-eps', 3]);
  t.ok(); t.press('DOWN'); t.press('OK'); assert.deepEqual(t.asked(), [['carryon', { from: 'episode', play: 5, id: 'a' }]]);
  assert.deepEqual(t.says(), ['Opening on your Mac…', 'Episode 6', '']); assert.equal(t.el('carry-p').style.visibility, 'hidden', 'its place is kept');
});

test('after a film: nothing is said until the Mac has sent its list, or 3 s', () => {
  const t = home(); film(t); assert.equal(t.says(), null); t.run('stop()'); assert.equal(t.el('statusbox').style.visibility, 'hidden', 'no Ready to play for a moment');
  t.tick(1500); t.msg(list(B, A)); assert.deepEqual([t.says()[1], t.at()], ['Big Buck Bunny', 'carry-resume']);
  film(t); t.run('stop()'); t.tick(1500); t.msg({ type: 'lastwatched' }); assert.equal(t.el('statusbox').style.visibility, '', 'nothing to offer: Ready to play');
  film(t); t.run('stop()'); t.tick(3100); assert.equal(t.el('statusbox').style.visibility, '', 'a Mac that says nothing');
  film(t); t.run('stop(); setConn(false, null)'); assert.equal(t.el('statusbox').style.visibility, '', 'no Mac: that is said at once');
});

test('an older Mac offers one film, without an id: no Remove, and it is asked as before', () => {
  const old = { type: 'lastwatched', title: 'Film', positionSec: 1560, durationSec: 2520, at: NOW }, t = home(old, false);
  assert.deepEqual([t.buttons(), t.tiles().length], [['resume', 'start'], 0], 'one film without a picture needs no row'); t.ok();
  assert.deepEqual(t.asked(), [['carryon', { from: 'resume' }]]); assert.equal(t.el('carry-resume').textContent, 'Starting…');
  assert.equal(home({ ...old, frame: JPEG('x') }, false).tiles().length, 1, 'its picture is still shown');
});

test('the pointer: a click on another film shows it, a second one plays it', () => {
  const t = home(); t.tiles()[1].click(); assert.equal(t.says()[1], 'Big Buck Bunny'); assert.deepEqual(t.asked(), []);
  t.tiles()[1].click(); assert.deepEqual(t.asked(), [['carryon', { from: 'resume', id: 'b' }]]); t.tiles()[2].click(); assert.equal(t.says()[1], 'Big Buck Bunny', 'not while it is opening');
});

test('no film to go back to: Ready to play, and what to do', () => {
  const t = home(null); assert.equal(t.says(), null); assert.deepEqual([t.el('hint').textContent, t.el('lede').textContent, t.el('lede').hidden, t.el('eyebrow').hidden],
    ['Ready to play', 'Choose something in Spritz on your Mac.', false, true]);
});

test('home behind Can’t play leaves the remote there, and has it on Resume once you go back', () => {
  const t = home(null); film(t); t.v.error = { code: 4 }; t.v.L.error.forEach((f) => f({})); t.el('home').style.display = 'none'; t.el('fail-back').focus();
  t.msg(list(A, B)); assert.equal(t.at(), 'fail-back'); t.press('BACK'); assert.deepEqual([t.at(), t.says()[1]], ['carry-resume', 'Example Show · S01E05']);
});
test('the Play keys resume the film in hand, also from the row, and do nothing behind the Episodes panel', () => {
  const t = home(); t.press('DOWN'); t.press('RIGHT'); t.press('PLAY'); assert.deepEqual(t.asked(), [['carryon', { from: 'resume', id: 'b' }]]);
  const e = home(); e.el('carry-eps').click(); e.press('PLAY'); assert.deepEqual([e.asked(), e.el('eplist').hidden], [[], false]);
});
test('OK right after Back is a new press: Back from a note, or from the wait, does not use it up', () => {
  for (const end of [(t) => t.run("carryEnd('playing')"), () => {}]) {
    const t = home(); t.ok(); t.tick(2000); assert.equal(t.asked().length, 1); end(t);
    t.press('BACK'); assert.equal(t.at(), 'carry-resume'); t.tick(200); t.ok(); assert.equal(t.asked().filter((x) => x[0] === 'carryon').length, 2);
  }
});

// ---- found by the review of 2026-12-22 (each happened in the real page before it was fixed) ----
test('a film that has left the list can only be read about: OK, and on to the first one', () => {
  for (const pick of [false, true]) { // Resume, or an episode of it
    const t = home(); if (pick) { t.el('carry-eps').click(); t.press('DOWN'); t.press('OK'); } else t.ok();
    t.answer('changed'); t.msg(list(B, D)); assert.deepEqual([t.says()[0], t.says()[2], t.buttons(), t.at()], ['Your list has changed', 'Choose it again', ['ok'], 'carry-ok']);
    t.tick(1500); t.ok(); assert.deepEqual([t.says()[1], t.at(), t.asked().length], ['Big Buck Bunny', 'carry-resume', 1]);
  }
  const c = home(); c.ok(); c.msg(list(B, D)); c.press('BACK'); assert.deepEqual([c.says()[1], c.at()], ['Big Buck Bunny', 'carry-resume'], 'cancelled');
  const r = home(); r.ok(); r.answer('playing'); r.msg(list(B, D)); assert.deepEqual([r.says()[0], r.buttons()], ['Your Mac is playing something else', ['ok']], 'no Try again for it');
});
test('every film was on the drive that is gone: the reason stays until it is read', () => {
  const t = home(); t.ok(); t.answer('gone'); t.msg({ type: 'lastwatched' });
  assert.deepEqual([t.says().slice(0, 2), t.buttons(), t.at()], [['It’s no longer on your Mac', 'Example Show · S01E05'], ['ok'], 'carry-ok']);
  t.tick(1500); t.ok(); assert.deepEqual([t.says(), t.el('statusbox').style.visibility, t.el('hint').textContent], [null, '', 'Ready to play']);
  const c = home(); c.ok(); c.answer('changed'); c.msg({ type: 'lastwatched' }); assert.deepEqual([c.says()[0], c.says()[2]], ['Your list has changed', ''], 'nothing to choose again');
});
test('a list that came during a film is not the one after it', () => {
  const t = home(); film(t); t.msg(list(B, A)); t.run('stop()'); assert.deepEqual([t.says(), t.el('statusbox').style.visibility], [null, 'hidden']);
  t.tick(1500); t.msg(list(D, B, A)); assert.equal(t.says()[1], 'Second Example · S02E07', 'and the first of the new one is in hand');
  film(t); t.msg(list(B, A)); t.run('setConn(false, null); stop()'); t.run('setConn(true, null)'); assert.equal(t.says(), null, 'also when the Mac was away as it ended');
});
test('another Mac: nothing of the first one stays, and its films show', () => {
  for (const go of ['changeMac()', 'pairAgain()']) for (const end of [(t) => t.answer('playing'), () => {}]) {
    const t = home(); t.ok(); end(t); t.run(go); t.run('authed = true; macLinked = true; hidePairing(); hideFind(); setConn(true, null)'); t.tick(3100); assert.equal(t.says(), null, go);
    t.sent.length = 0; t.msg(list(B, D)); assert.deepEqual([t.says()[1], t.buttons()], ['Big Buck Bunny', ['resume', 'start', 'remove']], go);
  }
});
test('a double click acts once, and a click a moment later is a new one', () => {
  const twice = (id, make = home, gap = 250) => { const t = make(); t.sent.length = 0; t.ptr(t.el(id)); t.tick(gap); const under = { 'carry-resume': 'carry-cancel', 'carry-again': 'carry-cancel', 'carry-cancel': 'carry-resume', 'carry-ok': 'carry-resume' }[id] || id; t.ptr(t.el(under)); return t.asked().map(([type, f]) => f.from || type); };
  const waiting = () => { const t = home(); t.ok(); t.tick(2000); return t; }, after = (why) => () => { const t = waiting(); t.answer(why); t.tick(2000); return t; };
  assert.deepEqual(twice('carry-resume'), ['resume']); assert.deepEqual(twice('carry-remove'), ['remove']); assert.deepEqual(twice('carry-cancel', waiting), ['cancel']);
  assert.deepEqual(twice('carry-again', after('playing')), ['resume']); assert.deepEqual(twice('carry-ok', after('gone')), []);
  assert.deepEqual(twice('carry-resume', home, 700), ['resume', 'cancel']);
  // The third press of OK after two quick ones is a new press: the key's own rule, not the pointer's.
  const k = home(); k.ok(); k.tick(300); k.ok(); k.tick(450); { let used = false; const e = { target: k.el('carry-cancel'), stopPropagation() { used = true; } }; k.el('home').L.click.forEach((f) => f(e)); assert.equal(used, false); }
});
test('while Episodes is open the buttons beside it are out of the pointer’s reach', () => {
  const t = home(); assert.equal(t.el('carry-btns').style.pointerEvents || '', ''); t.el('carry-eps').click(); assert.equal(t.el('carry-btns').style.pointerEvents, 'none');
  t.w.document.activeElement = null; t.el('home').L.click.forEach((f) => f({ target: t.el('carry'), stopPropagation() {} }));
  assert.equal(t.w.document.activeElement, t.el('eplist-options').children[4], 'a click beside the list leaves the remote on its row');
  t.press('BACK'); assert.equal(t.el('carry-btns').style.pointerEvents, '');
});
test('the pointer’s second click plays a film at the edge of the screen: the row waits for the arrows', () => {
  const t = home(list(...'abcdefgh'.split('').map((x) => one(x, 'Film ' + x)))), shift = () => (t.el('rail').style.transform || '').replace('translateX(0px)', '');
  t.ptr(t.tiles()[6]); assert.deepEqual([t.says()[1], shift()], ['Film g', '']); t.tick(700); t.ptr(t.tiles()[6]); assert.deepEqual(t.asked(), [['carryon', { from: 'resume', id: 'g' }]]);
  t.press('BACK'); t.press('DOWN'); assert.equal(shift(), 'translateX(-280px)', 'the remote brings it into view');
});
test('OK on Back of “Spritz stopped”, pressed twice, does not start the film', () => {
  const t = home(null); film(t); t.v.error = { code: 4 }; t.v.L.error.forEach((f) => f({})); assert.equal(t.el('fail').hidden, false); t.el('fail-back').focus();
  t.msg(list(A, B)); t.ok(); assert.equal(t.at(), 'carry-resume'); t.tick(300); t.ok(); assert.deepEqual(t.asked(), []); t.tick(1500); t.ok(); assert.equal(t.asked().length, 1);
});
test('the row moving under a pointer that lies still does not take the focus; a pointer that moves does', () => {
  const t = home(), doc = t.w.document.listeners, over = (b, x) => doc.mouseover.forEach((f) => f({ target: b, clientX: x, clientY: 850 })); t.press('DOWN');
  doc.mousemove.forEach((f) => f({ clientX: 900, clientY: 850 })); over(t.tiles()[2], 900); assert.equal(t.at(), 'tile 0'); over(t.tiles()[2], 912); assert.equal(t.at(), 'tile 2');
});
test('a click on nothing leaves the remote on a button', () => {
  const t = home(); t.ptr(null); assert.equal(t.at(), 'carry-resume'); t.w.document.activeElement = t.w.document.body; t.press('UP'); assert.equal(t.at(), 'carry-resume');
  t.run("showFind('')"); t.w.document.activeElement = null; t.ptr(null); assert.notEqual(t.at(), 'carry-resume', 'not behind another screen');
});
test('“Up next” for a file without an episode code: the day comes first, so only the name can be cut', () => {
  const at = NOW, v = (finished) => C.view({ kind: 'next', title: 'T', finished, at }, at).left;
  assert.deepEqual([v('S02E06'), v(''), v('The.Long.Night.1x04')], ['You finished S02E06 today', 'You finished the last episode today', 'Finished today: The.Long.Night.1x04']);
});
test('a long name of an episode that did not start is cut, not the words after it', () => {
  const name = 'The.Small.Town.Orchestra.S01E06.The.Long.Night.1080p.WEB-DL.H264-GRP', t = home(); film(t);
  assert.equal(t.run(`missedText(${JSON.stringify(name)})`), 'The.Small.Town.Orchestra.S01E06.The.Long.Ni… didn’t start'); assert.equal(t.run("missedText('E2')"), 'E2 didn’t start');
});
test('just connected: nothing is said until the list, or 3 s; the moving line goes with its words', () => {
  const t = tv(); t.run("macLinked = false; localStorage.setItem('spritz.macName', 'Living Room Mac'); macSearch = 'looking'; setConn(false, null)"); t.tick(1000); assert.equal(t.el('home').className, 'waiting');
  t.run('setConn(true, null)'); assert.equal(t.el('statusbox').style.visibility, 'hidden'); t.msg(list(A)); assert.equal(t.el('carry').hidden, false);
  const e = tv(); e.run('macLinked = false; setConn(false, null); setConn(true, null)'); e.msg({ type: 'lastwatched' }); assert.equal(e.el('statusbox').style.visibility, '', 'no films: said at once');
});
