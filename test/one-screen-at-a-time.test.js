'use strict';
// A film plays on one screen and another kind of screen is picked: a Spritz TV, then Google Cast, DLNA or AirPlay, or the
// other way round. Both played it. Nothing on the Mac could stop the first, the new one could begin minutes behind it, and
// after going on to a Spritz TV, Return to Mac ended on an empty player. The film moves: one screen at a time.
// The whole app runs (helpers/mac-app.js). The test is mpv, the TVs and the viewer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macApp, LENGTH } = require('./helpers/mac-app');

const HERE = 60, THERE = 500; // where the film was on the Mac when it left, and where the first screen has got to
// told: what that TV was asked. moved: what it is asked when the film comes to it at THERE. fromHere: at HERE.
const CASTS = {
  'Google Cast': { pick: (m) => m.device('Cast TV'), takes: (m, no) => m.castAnswers(no), plays: (m, at) => m.castPlays(at), told: (m) => m.tv.told, url: (m) => m.tv.url, casting: 'Casting to Cast TV', engine: 'chromecast', stream: 'cast' },
  DLNA: { pick: (m) => m.device('Dlna TV'), takes: (m, no) => m.dlnaAnswers(no), plays: (m, at) => m.dlnaPlays(at), told: (m) => m.dl.told, url: (m) => m.dl.url, casting: 'Casting to Dlna TV', engine: 'dlna', stream: 'dlna' },
  // AirPlay is picked on macOS's own sheet, so there is no waiting for the TV: the add-on says when it has it.
  AirPlay: { pick: (m) => m.airplayOn(), takes: async () => {}, plays: (m, at) => m.airplayPlays(at), url: (m) => m.air.item, casting: 'Playing on AirPlay', engine: 'airplay' }
};
const up = (m, id) => !m.el(id).classList.contains('hidden');
// What the viewer sees on the Mac, and what its buttons control.
const shown = (m) => ({
  casting: up(m, 'casting-overlay') ? m.el('casting-overlay').querySelector('.cast-text').textContent : null, controls: m.run('engine') === 'receiver' ? m.run('activeReceiver.id') : m.run('engine'),
  icon: m.run("icPlay.classList.contains('hidden')") ? 'pause' : 'play', paused: m.run('st.paused'), clock: m.run('curEl.textContent'), volume: !m.el('vol').disabled,
  note: up(m, 'handback') ? m.el('handback-text').textContent : null, message: m.el('toast').textContent || null, waiting: up(m, 'spinner'), resume: up(m, 'resume-btn')
});
const ON = (casting, controls, clock, more) => ({ casting, controls, icon: 'pause', paused: false, clock, volume: controls !== 'lounge', note: null, message: null, waiting: false, resume: false, ...more });
const HERE_AT = (clock, more) => ({ casting: null, controls: 'mpv', icon: 'play', paused: true, clock, volume: true, note: null, message: null, waiting: false, resume: false, ...more });
const FILM = (file, at) => ({ file, paused: true, at });

async function app(t, opts) { const m = await macApp(opts); t.after(m.end); await m.open(HERE); return m; }
async function onDen(t, opts) { const m = await app(t, opts); await m.spritz('Den'); await m.ready(); await m.plays('den', THERE); m.told.length = 0; return m; }
async function onCast(t, c, opts) { const m = await app(t, opts); await c.pick(m); await c.takes(m); await c.plays(m, THERE); await m.pass(5000); await c.plays(m, THERE); if (c.told) c.told(m).length = 0; return m; }

// ---- from a Spritz TV to another kind of screen
for (const [name, c] of Object.entries(CASTS)) {
  const file = name === 'AirPlay' ? '/Film.mp4' : '/Film.mkv'; // while a Spritz TV plays an MKV, AirPlay has nothing to play (below)

  test('from a Spritz TV to ' + name + ': the film moves', async (t) => {
    const m = await onDen(t, { file });
    await c.pick(m);
    assert.deepEqual(m.told, [['den', 'stop']], 'let go at the pick');
    assert.deepEqual(m.streams.map((s) => s.open), [false]);
    if (c.told) assert.deepEqual([m.screens(), c.told(m)], [[], ['load ' + THERE]]);
    await c.takes(m); if (name === 'AirPlay') assert.equal(m.air.at, THERE);
    await c.plays(m, THERE + 5);
    assert.deepEqual(m.screens(), [name]);
    await m.pass(5000); await c.plays(m, THERE + 5); // the DLNA hint goes after a few seconds
    assert.deepEqual(shown(m), ON(c.casting, c.engine, '8:25'));
    assert.ok(m.served.has(c.url(m)), 'the Spritz TV\'s Stop leaves the film where the new screen reads it');
    await m.click(m.el('cast-stop')); await m.settle();
    assert.deepEqual([m.told, m.screens()], [[['den', 'stop']], []]);
    assert.equal(Math.round(m.film.at), THERE + 5);
  });

  test('from a Spritz TV still getting ready to ' + name + ': that TV never gets the film', async (t) => {
    const m = await app(t, { file }); await m.spritz('Den');
    await c.pick(m); await m.ready(); await c.takes(m); await c.plays(m, HERE + 5);
    assert.deepEqual(m.told, [['den', 'stop']]);
    assert.deepEqual([m.screens(), m.streams.map((s) => s.open)], [[name], [false]]);
    await m.pass(5000); await c.plays(m, HERE + 5);
    assert.deepEqual(shown(m), ON(c.casting, c.engine, '1:05'));
  });
}

test('a film from the web goes from a Spritz TV to Google Cast at its place, and the Mac reads far ahead again', async (t) => {
  const file = 'https://films.example/film.mp4', m = await onDen(t, { file }), ahead = m.mpvSet['demuxer-max-bytes'];
  await m.device('Cast TV'); await m.castAnswers();
  assert.deepEqual([m.screens(), m.told, m.tv.told, m.tv.url], [['Google Cast'], [['den', 'stop']], ['load ' + THERE], file]);
  assert.ok(m.mpvSet['demuxer-max-bytes'] > ahead, 'it read less while the TV had the film');
});
test('DLNA is told how long the film is when it comes from a Spritz TV, as when it comes from the Mac', async (t) => {
  const m = await onDen(t); await m.device('Dlna TV'); assert.equal(m.dl.length, LENGTH);
});
test('AirPlay keeps its film when it goes from a Spritz TV to Google Cast', async (t) => {
  const m = await onDen(t, { file: '/Film.mp4' }); await m.device('Cast TV'); await m.castAnswers(); assert.ok(m.served.has(m.main('castUrl')));
});

test('while Google Cast gets ready the film waits on the Mac, at its place', async (t) => {
  const m = await onDen(t); m.hold('cast'); await m.device('Cast TV');
  assert.deepEqual([m.screens(), m.film], [[], FILM('/Film.mkv', THERE)]);
  assert.deepEqual(shown(m), HERE_AT('8:20', { waiting: true }));
  await m.release(); await m.castAnswers(); await m.castPlays(THERE); assert.deepEqual(m.screens(), ['Google Cast']);
});

const NOTE = 'The TV stopped. Paused here at 8:20.';
for (const [what, name, refuse, message] of [
  ['no stream can be made for it', 'Google Cast', (m) => m.refuse('cast'), 'Cast: This source can’t be cast to this TV.'],
  ['no stream can be made for it', 'DLNA', (m) => m.refuse('dlna'), 'DLNA: This source can’t be cast to a DLNA TV (a still-downloading torrent isn’t a complete file DLNA can play — try AirPlay).'],
  ['the TV refuses it', 'Google Cast', null, 'Cast: no'], ['the TV refuses it', 'DLNA', null, 'DLNA: no']
]) {
  test('from a Spritz TV to ' + name + ', and ' + what + ': the film is here, paused at its place, and says so', async (t) => {
    const m = await onDen(t), c = CASTS[name]; if (refuse) refuse(m);
    await c.pick(m); await c.takes(m, new Error('no'));
    assert.deepEqual([m.screens(), m.told, m.film], [[], [['den', 'stop']], FILM('/Film.mkv', THERE)]);
    assert.deepEqual(shown(m), HERE_AT('8:20', { note: NOTE, message }));
  });
}
test('from a Spritz TV to AirPlay, and it never plays: the film is here, paused at its place, and says so', async (t) => {
  const m = await onDen(t, { file: '/Film.mp4' }); m.air.broken = true;
  await m.airplayOn(); await m.airplayFails();
  assert.deepEqual([m.screens(), m.told, m.film], [[], [['den', 'stop']], FILM('/Film.mp4', THERE)]);
  assert.deepEqual([shown(m).casting, shown(m).controls, shown(m).paused, shown(m).icon, shown(m).clock], [null, 'mpv', true, 'play', '8:20']);
});
test('AirPlay has nothing to play while a Spritz TV plays an MKV: that TV plays on', async (t) => {
  const m = await onDen(t); await m.airplayOn();
  assert.deepEqual([m.screens(), m.told, shown(m)], [['Den'], [], ON('Playing on Den', 'den', '8:20', { volume: false })]);
});

const fails = (m, more) => m.svc.emit('playback-error', { receiverId: 'den', mediaId: m.tvs.den.film, epoch: null, message: 'Format error', fatal: true, ...more });
const late = {
  'still playing': (m) => m.plays('den', THERE + 2),
  'stopped': (m) => m.empties('den'),
  'its app closed': (m) => m.empties('den', { closed: true }),
  'gone from the network for good': (m) => m.empties('den', { closed: true, lost: true }),
  'its player failing on the closed stream': (m) => fails(m),
  'an audio change that came to nothing': (m) => m.svc.emit('track-request-error', { receiverId: 'den', why: 'Audio selection superseded' }),
  'left Spritz': (m) => m.svc.emit('away', { receiverId: 'den', hidden: true })
};
for (const [what, say] of Object.entries(late)) {
  test('late news from the Spritz TV changes nothing here: ' + what, async (t) => {
    const m = await onDen(t); await m.device('Cast TV');
    await say(m); await m.settle(); assert.deepEqual(shown(m), HERE_AT('8:20', { waiting: true }), 'while Google Cast gets ready');
    await m.castAnswers(); await m.castPlays(THERE + 5); await say(m); await m.settle();
    assert.deepEqual([shown(m), m.screens(), m.told], [ON('Casting to Cast TV', 'chromecast', '8:25'), ['Google Cast'], [['den', 'stop']]]);
    assert.ok(m.served.has(m.tv.url));
  });
}

test('a Spritz TV took the film just as Google Cast was picked: its answer comes too late', async (t) => {
  const m = await app(t), play = m.answers['receiver.play']; let arrive;
  m.answers['receiver.play'] = async (...a) => { const answer = await play(...a); await new Promise((r) => { arrive = r; }); return answer; };
  await m.spritz('Den'); await m.ready(); await m.device('Cast TV'); arrive(); await m.settle(); await m.castAnswers(); await m.castPlays(HERE + 5);
  assert.deepEqual([shown(m), m.screens(), m.told], [ON('Casting to Cast TV', 'chromecast', '1:05'), ['Google Cast'], [['den', 'load', HERE], ['den', 'stop']]]);
});
test('a film opening for a Spritz TV, and Google Cast picked before it has loaded: that TV does not get it', async (t) => {
  const m = await app(t); m.run("routeSource('/Next.mkv', false, { autoNext: true }); receiverAdvanceId = 'den'"); await m.device('Cast TV');
  await m.ready(); await m.castAnswers(); assert.deepEqual([m.screens(), m.told], [['Google Cast'], []]);
});
test('a Spritz TV failed on the film and it played on here: Google Cast starts from here', async (t) => {
  const m = await onDen(t); fails(m); await m.settle(); // the service says no more than that (heldOn)
  await m.click(m.el('handback-play')); await m.pass(3000); await m.device('Cast TV'); assert.deepEqual(m.tv.told, ['load ' + (THERE + 3)]);
});
for (const [what, more] of [['an error that does not end the film', { fatal: false }], ['the end of the film before', { mediaId: 'before' }]]) {
  test(what + ' on the Spritz TV: Google Cast still starts from its place', async (t) => {
    const m = await onDen(t); fails(m, more); await m.settle(); await m.device('Cast TV'); assert.deepEqual(m.tv.told, ['load ' + THERE]);
  });
}
test('a Spritz TV that had asked for the film is told it went elsewhere', async (t) => {
  const m = await app(t); m.run("tvRequest.begin('den', 'carryon', 7)"); await m.spritz('Den'); m.forget();
  await m.device('Cast TV');
  assert.deepEqual(m.calls('receiver.command').map(([id, what, a]) => [id, what, a.state, a.reason, a.req]), [['den', 'answer', 'failed', 'replaced', 7]]);
});

// ---- from another kind of screen to a Spritz TV
for (const [name, c] of Object.entries(CASTS)) {
  test('from ' + name + ' to a Spritz TV: the film moves', async (t) => {
    const m = await onCast(t, c); await m.spritz('Lounge');
    assert.deepEqual([m.screens(), m.film], [[], FILM('/Film.mkv', THERE)], 'let go at the pick, and the film is back in the Mac\'s player');
    if (c.told) assert.deepEqual(c.told(m), ['stop']);
    assert.deepEqual(shown(m), HERE_AT('8:20', { message: 'Getting Lounge ready…' }), 'where it waits, at its place, and says what for');
    await m.ready(); await m.plays('lounge', THERE + 10);
    assert.deepEqual([m.told, m.screens(), m.main('castEngine')], [[['lounge', 'load', THERE]], ['Lounge'], 'mpv']);
    assert.deepEqual(shown(m), ON('Playing on Lounge', 'lounge', '8:30'));
    await m.click(m.el('cast-stop')); await m.settle();
    assert.deepEqual([m.screens(), m.film], [[], FILM('/Film.mkv', THERE + 10)], 'Return to Mac has a film to return to');
    assert.deepEqual(shown(m), HERE_AT('8:30', { note: 'Back on this Mac. Paused here at 8:30.' }));
  });

  test('from ' + name + ' to a Spritz TV that cannot take it: the film is here, paused at its place, and says so', async (t) => {
    const m = await onCast(t, c); m.refuse('lounge'); await m.spritz('Lounge'); await m.ready();
    assert.deepEqual([m.screens(), m.film], [[], FILM('/Film.mkv', THERE)]);
    assert.deepEqual(shown(m), HERE_AT('8:20', { note: NOTE, message: 'receiver is not connected' }));
    await m.click(m.el('handback-play')); await m.settle(); assert.deepEqual(m.screens(), ['Mac']);
  });
}

for (const [what, reached, clock] of [['', THERE, '8:20'], [', before the first TV said where it is', null, '1:00']]) {
  test('a Spritz TV cannot take it before the Mac has the film open again' + what + ': it is here at its place all the same', async (t) => {
    const c = CASTS['Google Cast'], m = reached ? await onCast(t, c) : await app(t), note = 'The TV stopped. Paused here at ' + clock + '.'; if (!reached) { await c.pick(m); await c.takes(m); }
    m.refuse('lounge'); m.hold('mpv'); await m.spritz('Lounge'); await m.ready(); assert.equal(shown(m).note, note);
    await m.release(); assert.deepEqual([m.film, shown(m)], [FILM('/Film.mkv', reached || HERE), HERE_AT(clock, { note, resume: !!reached, message: 'receiver is not connected' })]); // Resume is offered as after Stop Casting
  });
}
test('played on here while the Spritz TV got ready, which then could not take it: it plays on', async (t) => {
  const m = await onCast(t, CASTS['Google Cast']); m.refuse('lounge'); await m.spritz('Lounge');
  await m.click(m.el('playpause')); await m.pass(4000); await m.ready();
  assert.deepEqual([m.screens(), shown(m)], [['Mac'], HERE_AT('8:24', { icon: 'pause', paused: false, message: 'receiver is not connected' })]);
});

test('from AirPlay to a Spritz TV and back to AirPlay', async (t) => {
  const m = await onCast(t, CASTS.AirPlay, { file: '/Film.mp4' }); await m.spritz('Lounge'); await m.ready(); await m.plays('lounge', THERE + 10); await m.pass(2000);
  await m.airplayOn(); assert.deepEqual([m.screens(), m.air.at, m.told[m.told.length - 1]], [['AirPlay'], THERE + 10, ['lounge', 'stop']]);
});
for (const [name, waits] of [['Google Cast', "castAdvanceHost = 'cast-1'"], ['DLNA', "dlnaAdvanceRef = 'http://dlna-1/d.xml'"], ['AirPlay', 'airplayAdvance = true']]) {
  test('the next episode was to follow on ' + name + ', and a Spritz TV is picked first: it goes there', async (t) => {
    const m = await macApp(); t.after(m.end); m.hold('hls'); await m.open(HERE); m.run(waits); // it goes on once it can be cast
    await m.spritz('Lounge'); await m.release(); await m.castAnswers(); await m.dlnaAnswers(); await m.ready(); await m.plays('lounge', HERE + 5);
    assert.deepEqual([m.screens(), m.told], [['Lounge'], [['lounge', 'load', HERE]]]);
  });
}
test('from a Spritz TV to Google Cast, and before that answers to another Spritz TV that cannot take it: the film is here, and says so', async (t) => {
  const m = await onDen(t); m.refuse('lounge'); m.hold('cast'); await m.device('Cast TV'); await m.spritz('Lounge'); await m.release(); await m.ready();
  assert.deepEqual([m.screens(), m.film, m.told], [[], FILM('/Film.mkv', THERE), [['den', 'stop']]]);
  assert.deepEqual(shown(m), HERE_AT('8:20', { note: NOTE, message: 'receiver is not connected' }));
});

for (const name of ['Google Cast', 'DLNA']) {
  const c = CASTS[name], TOO_LATE = { message: 'receiver is not connected' };
  const quiet = async (m) => { await m.pass(80000); assert.equal(shown(m).message, null, 'nobody waits for the first TV any more'); };

  test(name + ' picked, its stream still being made, and then a Spritz TV: only that one plays', async (t) => {
    const m = await app(t); m.hold(c.stream); await c.pick(m); await m.spritz('Lounge');
    assert.deepEqual([m.screens(), shown(m).waiting], [['Mac'], false], 'the film never left the Mac: it plays on until the TV has it');
    await m.release(); await m.ready(); await m.plays('lounge', HERE + 5);
    assert.deepEqual([m.screens(), m.told, c.told(m)], [['Lounge'], [['lounge', 'load', HERE]], []]);
    assert.deepEqual(shown(m), ON('Playing on Lounge', 'lounge', '1:05'));
    await m.click(m.el('cast-stop')); await m.settle(); assert.deepEqual([m.screens(), [...m.served]], [[], []], 'and nothing is kept for the first');
  });
  test(name + ' picked, its stream still being made, and then a Spritz TV that cannot take it: the film plays on here', async (t) => {
    const m = await app(t); m.refuse('lounge'); m.hold(c.stream); await c.pick(m); await m.spritz('Lounge'); await m.release(); await m.ready();
    assert.deepEqual([m.screens(), shown(m)], [['Mac'], HERE_AT('1:00', { icon: 'pause', paused: false, ...TOO_LATE })]);
    await quiet(m);
  });

  test(name + ' picked, the TV still to answer, and then a Spritz TV: only that one plays', async (t) => {
    const m = await app(t); await c.pick(m); await m.spritz('Lounge');
    assert.deepEqual([m.film, shown(m)], [FILM('/Film.mkv', HERE), HERE_AT('1:00', { message: 'Getting Lounge ready…' })]);
    await c.takes(m); await m.ready(); await m.plays('lounge', HERE + 5);
    assert.deepEqual([m.screens(), m.told, c.told(m)], [['Lounge'], [['lounge', 'load', HERE]], ['load ' + HERE, 'stop']]);
    assert.deepEqual(shown(m), ON('Playing on Lounge', 'lounge', '1:05'));
    await m.click(m.el('cast-stop')); await m.settle(); assert.deepEqual(m.film, FILM('/Film.mkv', HERE + 5));
  });
  test(name + ' picked, the TV still to answer, and then a Spritz TV that cannot take it: the film is here, and says so', async (t) => {
    const m = await app(t); m.refuse('lounge'); await c.pick(m); await m.spritz('Lounge'); await c.takes(m); await m.ready();
    assert.deepEqual([m.screens(), m.film], [[], FILM('/Film.mkv', HERE)]);
    assert.deepEqual(shown(m), HERE_AT('1:00', { note: 'The TV stopped. Paused here at 1:00.', ...TOO_LATE }));
    await quiet(m);
  });
}

test('the Spritz TV that plays it, picked again: it starts again where that cast began, as before', async (t) => {
  const m = await onDen(t); await m.spritz('Den'); await m.ready();
  assert.deepEqual([m.told, m.screens(), m.main('castEngine')], [[['den', 'load', HERE]], ['Den'], 'mpv']);
});
test('Google Cast picked again while it plays there: it starts again from its place, as before', async (t) => {
  const m = await onCast(t, CASTS['Google Cast']); await m.device('Cast TV'); await m.castAnswers(); await m.castPlays(THERE);
  assert.deepEqual([m.tv.told, m.screens(), m.told], [['stop', 'load ' + THERE], ['Google Cast'], []]);
});

// ---- as before
test('a cast picked on the Mac that cannot have the film leaves the note that was there', async (t) => {
  const m = await onDen(t); await m.click(m.el('cast-stop')); await m.settle(); m.refuse('cast'); await m.device('Cast TV');
  assert.deepEqual(shown(m), HERE_AT('8:20', { note: 'Back on this Mac. Paused here at 8:20.', message: 'Cast: This source can’t be cast to this TV.' }));
});
test('a Spritz TV that asked for the film and is stopped on its remote before it comes is still told', async (t) => {
  const m = await app(t); m.run("tvRequest.begin('den', 'carryon', 7)"); await m.spritz('Den'); m.forget(); await m.empties('den');
  assert.deepEqual(m.calls('receiver.command').map(([, , a]) => [a.state, a.reason]), [['failed', 'prepare']]);
});
test('a film still buffering here goes on saying so while a Spritz TV gets ready', async (t) => {
  const m = await app(t); await m.emit('player.onEvent', { type: 'property-change', name: 'paused-for-cache', value: true }); await m.spritz('Den');
  assert.ok(shown(m).waiting);
});
