'use strict';
// A film with a saved place is opened on the Mac: "Resume from 30:00" shows for a few seconds. Picked for a Spritz TV
// in that time, it started on the TV where mpv was (the first seconds), the offer stayed on a screen nobody was
// watching, and the TV's saves wrote over the place. Decided 2026-12-23: picking a TV while Resume is showing takes
// the offer. The whole window runs; the test is mpv, the main process, the TV and the viewer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macWindow } = require('./helpers/mac-window');

const FILM = '/Film.mkv', LONG = 3000, PLACE = 1800, TV = { id: 'lg', name: 'LG', status: 'online' };
const mpv = (m, name, value) => m.emit('player.onEvent', { type: 'property-change', name, value });
async function opened(entry = { pos: PLACE, dur: LONG }) {
  let place = entry && entry.pos;
  const m = macWindow({ 'history.recents': () => [], 'receiver.list': () => [TV], 'receiver.pending': () => [], 'receiver.command': () => ({ ok: true }),
    'receiver.play': () => ({ ok: true, mediaId: 'm1' }), 'history.get': () => entry ? { ...entry, pos: place } : null, 'history.save': (key, pos) => { place = pos; } });
  await m.settle(); await m.emit('receiver.onEvent', { type: 'targets', targets: [TV] });
  m.run('routeSource(' + JSON.stringify(FILM) + ')'); await m.settle();
  await m.emit('player.onEvent', { type: 'file-loaded' });
  for (const [name, value] of [['duration', LONG], ['time-pos', 2], ['pause', false]]) await mpv(m, name, value);
  m.forget(); return Object.assign(m, { place: () => place });
}
const offered = (m) => !m.el('resume-btn').classList.contains('hidden');
const pick = (m) => m.click(m.el('receiver-list').children.find((li) => li.textContent.includes('LG')));
const starts = (m) => m.calls('receiver.play').map(([id, opts]) => [id, opts && Number.isFinite(opts.startSec) ? opts.startSec : 'where mpv is']);

test('picked while Resume is showing: the TV starts at the saved place, and the Mac goes there too', async () => {
  const m = await opened(); assert.equal(offered(m), true);
  await pick(m);
  assert.deepEqual(starts(m), [['lg', PLACE]]);
  assert.deepEqual(m.calls('player.seek'), [[PLACE]], 'for when it comes back to the Mac');
  assert.equal(offered(m), false, 'the offer is answered');
});

test('the Resume button itself works as it did', async () => {
  const m = await opened(); await m.click(m.el('resume-btn'));
  assert.deepEqual([m.calls('player.seek'), offered(m), starts(m)], [[[PLACE]], false, []]);
});

test('picked after the offer has gone: it starts where the Mac is, as before', async () => {
  const m = await opened(); await m.tick(9000); assert.equal(offered(m), false);
  await pick(m);
  assert.deepEqual([starts(m), m.calls('player.seek')], [[['lg', 'where mpv is']], []]);
});

test('with nothing to resume, or Resume already pressed, a pick goes as before', async () => {
  const m = await opened(null); await pick(m);
  assert.deepEqual([starts(m), m.calls('player.seek')], [[['lg', 'where mpv is']], []]);
  const n = await opened(); await n.click(n.el('resume-btn')); await mpv(n, 'time-pos', PLACE + 1); n.forget(); await pick(n);
  assert.deepEqual([starts(n), n.calls('player.seek')], [[['lg', 'where mpv is']], []]);
});
