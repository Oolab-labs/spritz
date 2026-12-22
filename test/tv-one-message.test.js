'use strict';
// One message at a time over a film (design 2026-12-22, tv-redesign/whole-app, "waiting"). Up to three cards used to
// stack in the corner: the Mac had gone, a spot could not be resumed, subtitles had failed. Now there is one box, in the
// place where the panels open. What answers a key comes first, then a question, then what passes by, then what lasts.
// The remote only ever answers what can be seen.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tv, film, said: box, starve } = require('./helpers/tv-page');
const M = (() => { try { return require('../webos-receiver/messages'); } catch (e) { return { pick: () => 'no module' }; } })();

const BUTTONS = ['wait-keep', 'wait-stop', 'ep-cancel'];
const asks = (t) => t.el('note').hidden || t.el('note-btns').hidden ? [] : BUTTONS.filter((id) => !t.el(id).hidden);
const playing = (name) => { const t = tv(); if (name) t.w.localStorage.setItem('spritz.macName', name); film(t); t.tick(300); return t; };
const QUESTION = ['Nothing has arrived for a minute', 'No one is sharing this part right now'];
const RESUME = "showToast(SpritzNotices.resumeFailed(3723, hhmmss))", RESUMED = ['Couldn’t resume at 1:02:03', 'Started from the beginning instead'];

test('three things to say at once: one box, one after the other', () => {
  const t = playing('Living Room Mac');
  t.run("subtitleNotice('unavailable')"); assert.deepEqual(box(t), ['Subtitles unavailable', 'Select the track again to retry']);
  t.run('setConn(false)'); assert.deepEqual(box(t), ['Living Room Mac disconnected', 'Playback continues']);
  t.run(RESUME); assert.deepEqual(box(t), RESUMED);
  t.tick(8100); assert.deepEqual(box(t), ['Living Room Mac disconnected', 'Playback continues']);
  t.run('setConn(true)'); assert.deepEqual(box(t), ['Subtitles unavailable', 'Select the track again to retry']);
});

test('nothing that passes by covers a question', () => {
  const t = playing(); starve(t, 64);
  assert.deepEqual([box(t), asks(t), t.focus()], [QUESTION, ['wait-keep', 'wait-stop'], 'wait-keep']);
  t.run(RESUME); t.run("subtitleNotice('unavailable')");
  assert.deepEqual([box(t), asks(t), t.focus()], [QUESTION, ['wait-keep', 'wait-stop'], 'wait-keep']);
});

test('a panel opens in the same place: no message over it, and what passes by waits its turn', () => {
  const t = playing(); t.run("openTrackMenu('subtitle')"); t.run(RESUME);
  assert.equal(box(t), null, 'a message lies over the open panel');
  t.tick(20000); assert.equal(box(t), null);
  t.press('BACK'); assert.deepEqual(box(t), RESUMED, 'it went by unseen behind the panel');
  t.tick(7500); assert.deepEqual(box(t), RESUMED); t.tick(700); assert.equal(box(t), null);
});

test('OK presses what has the white fill, not a question elsewhere on the screen', () => {
  const t = playing(); starve(t, 64);
  t.press('UP'); assert.equal(t.focus(), 'tracks-choice');
  t.press('OK'); assert.equal(t.run('!!trackMenu'), true, 'OK on Subtitles answered the question instead');
  assert.equal(box(t), null);
  t.press('BACK'); assert.deepEqual([box(t), t.focus()], [QUESTION, 'tracks-choice']);
  t.press('DOWN'); assert.equal(t.focus(), 'wait-keep', 'Down from the icons goes back to the question');
  t.press('RIGHT'); assert.equal(t.focus(), 'wait-stop');
  t.press('OK'); assert.equal(t.run('media.id'), null, 'Stop stops');
});

test('when the controls hide by themselves, the question has the remote again', () => {
  const t = playing(); starve(t, 64); t.press('UP'); assert.equal(t.focus(), 'tracks-choice');
  for (let i = 0; i < 4; i++) { t.msg({ type: 'download', mediaId: 'm1', rate: 0, sources: 0 }); t.tick(1500); }
  assert.deepEqual([t.run('uiShown'), t.focus()], [false, 'wait-keep']);
});

test('CH+ while it asks: the next episode has the box for its time, then the question is back', () => {
  const t = playing(); starve(t, 64);
  t.press('CHUP'); t.msg({ type: 'episode', dir: 'next', title: 'E2' });
  assert.deepEqual([box(t), asks(t)], [['Next: E2', 'Press CH+ again to play'], []]);
  t.msg({ type: 'download', mediaId: 'm1', rate: 0, sources: 0 }); t.tick(4200);
  assert.deepEqual([box(t), asks(t), t.focus()], [QUESTION, ['wait-keep', 'wait-stop'], 'wait-keep']);
});

test('Back while it asks: the same card says what a second press does, and its buttons stay', () => {
  const t = playing(); starve(t, 64);
  t.press('BACK'); assert.deepEqual([box(t), asks(t), t.focus()], [[QUESTION[0], 'Press Back again to stop'], ['wait-keep', 'wait-stop'], 'wait-keep']);
  t.tick(3100); assert.deepEqual(box(t), QUESTION);
  t.press('BACK'); t.press('BACK'); assert.equal(t.run('media.id'), null);
});

test('Back over an episode card that only tells: Back answers first', () => {
  const t = playing(); t.press('CHUP'); t.msg({ type: 'episode', dir: 'next', title: 'E2' });
  t.press('BACK'); assert.deepEqual(box(t), ['Next: E2', 'Press CH+ again to play'], 'the first one hides the controls');
  t.press('BACK'); assert.deepEqual(box(t), ['Press Back again to stop', '']);
});

test('Stop on the question leaves nothing behind that takes the remote on the home screen', () => {
  const t = playing(); starve(t, 64); t.run(RESUME); t.press('RIGHT'); t.press('OK');
  assert.deepEqual([t.run('media.id'), box(t), BUTTONS.includes(t.focus())], [null, null, false]);
  t.tick(9000); assert.equal(box(t), null);
});

test('one sign of waiting: the ring rests while the box explains the wait, and turns while a panel hides the box', () => {
  const t = playing(); starve(t, 6);
  assert.deepEqual([box(t)[0], t.el('loading').hidden], ['Waiting for more of the film', true]);
  t.run("openTrackMenu('subtitle')"); t.tick(300); assert.deepEqual([box(t), t.el('loading').hidden], [null, false]);
  t.press('BACK'); t.tick(300); assert.equal(t.el('loading').hidden, true);
});

test('the Mac is called by its name, and a frozen film does not continue', () => {
  const t = playing('Living Room Mac'); t.run('setConn(false)');
  assert.deepEqual(box(t), ['Living Room Mac disconnected', 'Playback continues']);
  t.v.readyState = 2; t.tick(3000);
  assert.deepEqual([box(t), t.el('loading').hidden], [['Waiting for Living Room Mac', 'It may be asleep, or Spritz may be closed'], true]);
  const n = playing(); n.run('setConn(false)'); assert.equal(box(n)[0], 'Your Mac disconnected');
  n.v.readyState = 2; n.tick(3000); assert.equal(box(n)[0], 'Waiting for your Mac');
});

test('Cancel on a slow episode: only while it can be seen', () => {
  const t = tv(); t.run('macAnswers = true'); film(t); t.press('CHUP'); t.msg({ type: 'episode', dir: 'next', title: 'E2' }); t.press('CHUP');
  assert.deepEqual([box(t), asks(t)], [['E2', 'Opening on your Mac…'], []]);
  t.tick(15200); assert.deepEqual([box(t)[0], asks(t), t.focus()], ['E2', ['ep-cancel'], 'ep-cancel']);
  t.run("openTrackMenu('subtitle')"); assert.equal(box(t), null);
  t.sent.length = 0; t.press('OK'); assert.equal(t.sent.some((m) => m[0] === 'cancel'), false, 'OK in the panel cancelled the episode');
});

test('failed subtitles say so, then leave the film alone', () => {
  const t = playing(); t.run("subtitleNotice('unavailable')"); assert.ok(box(t));
  t.tick(8200); assert.equal(box(t), null);
  t.run("subtitleNotice('fetching', 'English')"); t.tick(30000);
  assert.deepEqual(box(t), ['Loading subtitles…', 'English'], 'still loading: still said');
});

const say = (t, more) => ({ mark: '', t, h: '', ...more });
test('the order, in one place', () => {
  const all = { episode: say('episode'), stuck: say('stuck', { ask: ['wait-keep'] }), back: null, toast: say('toast'), data: say('data'), away: say('away'), subs: say('subs'), format: say('format') };
  const seen = [];
  for (let i = 0; i < 9; i++) { const v = M.pick(all); if (!v) break; seen.push(v.kind); all[v.kind] = null; }
  assert.deepEqual(seen, ['episode', 'stuck', 'toast', 'data', 'away', 'subs', 'format']);
  assert.equal(M.pick({}), null);
});

test('Back answers over everything; over a question it takes only the line', () => {
  const back = say('Press Back again to stop');
  assert.equal(M.pick({ back, episode: say('E2') }).t, back.t);
  assert.equal(M.pick({ back, toast: say('x') }).t, back.t);
  const q = M.pick({ back, stuck: say('Nothing', { h: 'why', ask: ['wait-keep', 'wait-stop'], still: true }) });
  assert.deepEqual([q.kind, q.t, q.h, q.ask, q.still], ['stuck', 'Nothing', back.t, ['wait-keep', 'wait-stop'], true]);
});

// ---- found by the review of 2026-12-22: words that stayed behind a panel nobody could see any more ----
const fire = (t, ev) => (t.v.L[ev] || []).slice().forEach((f) => f({}));
const twice = (t) => { t.run('macAnswers = true'); t.press('CHUP'); t.msg({ type: 'episode', dir: 'next', title: 'E2' }); t.press('CHUP'); };
const OPENS = { Episodes: 'openEpisodes()', Subtitles: "openTrackMenu('subtitle')", Audio: "openTrackMenu('audio')", Settings: 'openSettings()', 'Size and colours': 'openStyleCard()' };
const SLOW = ['E2', 'Still opening. Slow downloads can take a minute or more'], SILENT = ['E2 didn’t start', 'Your Mac isn’t answering'];

for (const [name, open] of Object.entries(OPENS)) {
  test('the film ends with ' + name + ' open, then Play on Up next: a slow Mac is still spoken of', () => {
    const t = playing(); t.run('macAnswers = true'); t.run(open);
    Object.assign(t.v, { ended: true, paused: true }); fire(t, 'ended');
    t.msg({ type: 'upnext', title: 'E2', left: 8, seconds: 8 });
    assert.equal(t.run('filmPanelOpen()'), false, 'a panel is open under Up next, where nobody can see it');
    t.press('OK'); t.msg({ type: 'upnext', close: true });
    t.tick(16000); assert.deepEqual([box(t), asks(t), t.focus()], [SLOW, ['ep-cancel'], 'ep-cancel']);
    t.tick(46000); assert.deepEqual(box(t), SILENT);
  });

  test('the old stream dies with ' + name + ' open while the next episode opens: the card is there, and OK cancels', () => {
    const t = playing(); twice(t); t.tick(500); t.run(open);
    t.v.error = { code: 4, message: 'x' }; fire(t, 'error');
    assert.deepEqual(box(t), ['E2', 'Opening on your Mac…'], 'a black screen with no words');
    t.tick(16000); assert.deepEqual([box(t), asks(t)], [SLOW, ['ep-cancel']]);
    t.sent.length = 0; t.press('OK');
    assert.ok(t.sent.some(([type]) => type === 'cancel'), 'OK did nothing');
  });
}

test('an episode that did not start is said once the panel is closed, for its whole time', () => {
  const t = playing(); twice(t); t.tick(50000);
  t.press('UP'); t.press('OK'); assert.equal(t.run('!!trackMenu'), true);
  t.tick(30000); assert.equal(box(t), null);
  t.press('BACK'); assert.deepEqual(box(t), SILENT, 'it went by unseen behind the panel');
  t.tick(7500); assert.deepEqual(box(t), SILENT); t.tick(700); assert.equal(box(t), null);
  t.tick(20000); assert.equal(box(t), null);
  t.press('CHUP'); assert.equal(box(t)[0], 'Next episode…', 'and the next press has the box');
});

test('seen at once, it is up for 8 seconds, and a new press takes its place', () => {
  const t = playing(); twice(t); t.tick(61000); assert.deepEqual(box(t), SILENT);
  t.tick(7500); assert.equal(box(t), null);
  const u = playing(); twice(u); u.tick(61000); assert.deepEqual(box(u), SILENT);
  u.press('CHUP'); assert.equal(box(u)[0], 'Next episode…'); u.tick(4100); assert.equal(box(u), null, 'the old failure came back');
});

test('an episode picked while the film is paused: the remote leaves the icons, so Cancel gets it', () => {
  const t = playing(); t.run('macAnswers = true'); t.press('OK'); assert.equal(t.v.paused, true);
  t.press('UP'); t.run('openEpisodes()'); t.press('DOWN'); t.press('OK');
  assert.deepEqual([box(t), t.run('onIcon()')], [['E3', 'Opening on your Mac…'], false]);
  t.tick(16000); assert.deepEqual([asks(t), t.focus()], [['ep-cancel'], 'ep-cancel']);
  t.sent.length = 0; t.press('OK'); assert.ok(t.sent.some(([type]) => type === 'cancel'));
});

test('a frozen start is loaded again while the Mac is away: the TV goes on saying so', () => {
  const t = playing('Living Room Mac'); t.run('setConn(false)');
  assert.deepEqual(box(t), ['Living Room Mac disconnected', 'Playback continues']);
  t.run('load(media.loadMsg)'); assert.deepEqual(box(t), ['Living Room Mac disconnected', 'Playback continues']);
  t.run('setConn(true)'); assert.equal(box(t), null);
});

test('what the picture is, is said once, not again after every skip', () => {
  const t = tv(); t.msg({ type: 'load', mediaId: 'h', url: 'http://x/a.m3u8', title: 'x', startSec: 0, picture: 'hdr10' });
  fire(t, 'loadedmetadata'); fire(t, 'playing'); t.v.paused = false;
  assert.equal(box(t)[0], 'HDR10'); t.tick(6000); assert.equal(box(t), null);
  t.press('RIGHT'); t.tick(400); fire(t, 'seeked'); fire(t, 'playing'); assert.equal(box(t), null);
});

// ---- Found by the second review, 2026-12-22 -------------------------------------------------
const NEXT = { type: 'nextbutton', mediaId: 'm1', sec: 50, title: 'E2' };
const nextButton = (t) => { t.tick(6000); t.v.currentTime = 100; t.msg(NEXT); t.tick(2000); assert.match(t.el('nextep').className, /^on/, 'the button is up'); };
const count = (t, name) => { t.run(`var N_${name} = 0, F_${name} = ${name}; ${name} = function () { N_${name}++; return F_${name}.apply(null, arguments); }`); return () => t.run(`N_${name}`); };

test('the question and the Next episode button never fight over the box', () => {
  for (const dry of [50, 53, 56, 59]) {
    const t = playing(); t.run('macAnswers = true'); nextButton(t); starve(t, dry);
    t.press('OK'); assert.equal(t.run('nextAsked()'), true, 'asked');
    const paints = count(t, 'paintNote'); let most = 0;
    for (let i = 0; i < 80; i++) { const b = paints(); t.tick(250); most = Math.max(most, paints() - b); }
    assert.ok(most < 12, `dry for ${dry} s: the box was painted ${most} times in a quarter of a second`);
    assert.deepEqual(box(t), SLOW, 'the episode asked for has the box');
    assert.deepEqual(asks(t), ['ep-cancel']);
  }
});

test('a new try takes the old "didn’t start" away at once, from the Next episode button too', () => {
  const t = playing(); t.run('macAnswers = true'); nextButton(t); t.press('OK'); t.tick(61000);
  assert.deepEqual(box(t) && box(t)[0].replace(/^.* didn/, 'didn'), 'didn’t start'); // said, and the button is there again
  t.tick(1500); t.press('OK'); assert.equal(t.run('nextAsked()'), true, 'asked again');
  assert.equal(box(t), null, 'the old failure is gone');
});

for (const [name, open] of [['Episodes', "openEpisodes(); episodesKey('down')"], ['Audio', "openTrackMenu('audio')"], ['Timing', 'openTiming()']]) {
  test(`OK held, or pressed twice, in ${name}: the film goes on playing`, () => {
    for (const gaps of [[400, 60, 60, 60, 60, 60, 60], [250]]) {
      const t = playing(); t.run('macAnswers = true'); t.run(open); const toggled = count(t, 'togglePlayback');
      t.press('OK'); assert.equal(t.run('filmPanelOpen()'), false);
      gaps.forEach((ms) => { t.tick(ms); t.press('OK'); });
      assert.deepEqual([toggled(), t.v.paused, t.run('filmPanelOpen()')], [0, false, false]);
      t.tick(1500); t.press('OK'); // a new press counts: the film’s, or the icon’s that still has the remote
      assert.deepEqual([t.v.paused, t.run('filmPanelOpen()')], name === 'Audio' ? [false, true] : [true, false]);
    }
  });
}

test('OK held, or pressed twice, on Keep waiting or Cancel: the film goes on playing', () => {
  const t = playing(); starve(t, 64); assert.deepEqual(asks(t), ['wait-keep', 'wait-stop']);
  const toggled = count(t, 'togglePlayback'); t.press('OK'); t.tick(200); t.press('OK'); t.tick(60); t.press('OK');
  assert.deepEqual([toggled(), t.v.paused], [0, false]);
  // Cancel goes home, where the same key would be Resume.
  const c = playing(); twice(c); c.tick(16000); assert.deepEqual(asks(c), ['ep-cancel']);
  const home = count(c, 'idleNav'); c.press('OK'); assert.equal(c.run('media.id'), null); c.tick(200); c.press('OK'); c.tick(60); c.press('OK');
  assert.equal(home(), 0, 'the held key does nothing there'); c.tick(1500); c.press('OK'); assert.equal(home(), 1, 'a new press does');
});

test('Spritz stopped while an episode was on its way: nothing about it lies over that screen', () => {
  for (const ms of [0, 400, 900]) {
    const t = playing(); t.run('macAnswers = true'); nextButton(t); t.press('OK'); t.tick(300);
    t.run('setConn(false)'); t.tick(ms); t.v.error = { code: 2, message: '' }; fire(t, 'error');
    assert.equal(t.el('fail').hidden, false, 'the screen is up'); assert.equal(box(t), null, `${ms} ms`); t.tick(20000); assert.equal(box(t), null);
  }
});

test('OK pressed twice quickly still goes from the icon through Settings to Subtitles', () => {
  const t = playing(); t.run('openSettings()'); t.press('OK'); assert.ok(t.run('trackMenu'), 'Subtitles is open'); t.press('DOWN'); t.tick(100); t.press('OK');
  assert.equal(t.run('filmPanelOpen()'), false, 'and a language can be picked at once');
});

// ---- Found by the third review, 2026-12-22 --------------------------------------------------
test('OK pressed again and again after a panel closed: the film answers by the second press', () => {
  for (const gap of [450, 700, 900]) for (const open of ['openTiming()', "openEpisodes(); episodesKey('down')"]) {
    const t = playing(); t.run('macAnswers = true'); t.run(open); t.press('OK'); let n = 0;
    while (!t.v.paused && n < 12) { t.tick(gap); t.press('OK'); n++; }
    assert.ok(n <= 2, `every ${gap} ms after ${open}: paused at press ${n}`);
  }
});

test('OK held on Timing does not answer the question that was waiting behind it', () => {
  for (const gaps of [[250], [400, 60, 60, 60, 60]]) {
    const t = playing(); twice(t); t.tick(9000); t.run('openTiming()'); t.tick(7000); assert.equal(box(t), null, 'nobody has seen it');
    t.press('OK'); assert.deepEqual(asks(t), ['ep-cancel'], 'now it is there');
    gaps.forEach((ms) => { t.tick(ms); t.press('OK'); });
    assert.deepEqual([t.run('media.id'), asks(t)], ['m1', ['ep-cancel']], 'the film goes on, and so does the episode');
    t.tick(1500); t.press('OK'); assert.equal(t.run('media.id'), null, 'a press of its own cancels');
  }
});

test('OK held, or pressed twice, on Later: the film goes on playing', () => {
  const t = playing(); t.run('showRemovedOver()'); assert.equal(t.run('rmOverUp'), true); t.run('rmFocus = 0'); t.el('rm-later').focus();
  const toggled = count(t, 'togglePlayback'); t.press('OK'); assert.equal(t.run('rmOverUp'), false);
  for (const ms of [400, 60, 60]) { t.tick(ms); t.press('OK'); } assert.deepEqual([toggled(), t.v.paused], [0, false]);
});

test('a film that dies in its credits: no Next episode button over Can’t play', () => {
  for (const dry of [0, 64]) {
    const t = playing(); t.run('macAnswers = true'); nextButton(t); if (dry) { starve(t, dry); assert.deepEqual(asks(t), ['wait-keep', 'wait-stop']); }
    t.v.error = { code: 4, message: '' }; fire(t, 'error'); assert.equal(t.el('fail').hidden, false);
    assert.equal(t.el('nextep').className, ''); t.tick(5000); assert.equal(t.el('nextep').className, '');
  }
});
