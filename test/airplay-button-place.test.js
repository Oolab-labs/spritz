'use strict';
// macOS's own AirPlay button is a native view laid over the AirPlay row of the cast menu: above the page, whatever is drawn
// there. When a paired TV came online with the menu open the rows changed places, the menu kept its size, and nothing told
// main: the button stayed 48px off, on that TV's row, and a click on the TV's icon opened AirPlay. It also stayed over
// Settings and Open URL, where it took their clicks. The window runs as shipped (helpers/mac-window.js); the test says where
// the row and the menu are, which only a real page knows.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macWindow } = require('./helpers/mac-window');

async function withMenuOpen() {
  const m = macWindow({ 'history.recents': () => [], 'receiver.list': () => [], 'receiver.pending': () => [], vpnStatus: { active: false } }); await m.settle();
  const at = { menu: [100, 400], row: 200 }, box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  const open = () => !m.el('menu-cast').classList.contains('hidden');
  m.el('menu-cast').getBoundingClientRect = () => open() ? box(600, at.menu[0], 300, at.menu[1] - at.menu[0]) : box(0, 0, 0, 0);
  m.el('cast-airplay-row').getBoundingClientRect = () => open() ? box(606, at.row, 288, 44) : box(0, 0, 0, 0);
  m.el('cast-airplay-row').scrollIntoView = () => { at.row = Math.min(Math.max(at.row, at.menu[0]), at.menu[1] - 44); };
  // What main was told last: where the button is, or that it is away.
  const button = () => { const l = m.sent().filter(([n]) => n !== 'airplay.openPicker'), last = l[l.length - 1]; return last && last[0] === 'airplay.showButton' ? last[1].y : 'away'; };
  const tell = ['airplay.showButton', 'airplay.hideButton', 'airplay.openPicker'];
  m.sent = () => m.log.filter(([n]) => tell.includes(n));
  await m.click(m.el('cast')); await m.tick(50);
  return { m, at, open, button };
}

test('the button is on its row when the menu opens', async () => {
  const { button } = await withMenuOpen(); assert.equal(button(), 200);
});

test('the row moves and nothing else says so: the button goes with it', async () => {
  const { m, at, button } = await withMenuOpen();
  at.row = 248; await m.tick(50); assert.equal(button(), 248);
  at.row = 156; await m.tick(50); assert.equal(button(), 156);
});

test('out of the visible part of the menu the button is away, and comes back with its row', async () => {
  const { m, at, button } = await withMenuOpen();
  at.row = 380; await m.tick(50); assert.equal(button(), 'away');
  at.row = 300; await m.tick(50); assert.equal(button(), 300);
});

test('a menu that stands still says nothing more', async () => {
  const { m } = await withMenuOpen(), before = m.sent().length;
  await m.tick(2000); assert.equal(m.sent().length, before);
});

test('the menu closes: the button goes away and stays away', async () => {
  const { m, at, button } = await withMenuOpen();
  await m.key(27, 'Escape'); assert.equal(button(), 'away');
  const n = m.sent().length; at.row = 248; await m.tick(500); assert.equal(m.sent().length, n);
});

for (const [name, show, id] of [['Settings', (m) => m.emit('menu.onAction', 'settings'), 'settings-modal'], ['Open URL', (m) => m.emit('menu.onAction', 'open-url'), 'url-modal'],
  ['the list of a torrent’s files', (m) => { m.run('torrentActive = true'); return m.emit('torrent.onMetadata', { files: [1, 2].map((i) => ({ index: i, name: 'E0' + i + '.mkv', length: 1e9, playable: true })) }); }, 'torrent-modal']]) {
  test(name + ' opens over the cast menu: the menu closes and the button is not left on top', async () => {
    const { m, open, button } = await withMenuOpen();
    await show(m); await m.tick(100);
    assert.equal(m.el(id).classList.contains('hidden'), false);
    assert.deepEqual([open(), button()], [false, 'away']);
  });
}

for (const [how, press] of [['a click on', (m) => m.click(m.el('cast-airplay-row'))], ['Enter on', async (m) => { m.el('cast-airplay-row').focus(); await m.key(13, 'Enter'); }]]) {
  test(how + ' a row that is partly cut off brings it into view first: macOS opens nothing from a button that is away', async () => {
    const { m, at } = await withMenuOpen(); at.row = 380; await m.tick(50); const n = m.sent().length;
    await press(m);
    assert.deepEqual(m.sent().slice(n).map(([name, r]) => [name, r && r.y]), [['airplay.showButton', 356], ['airplay.openPicker', undefined]]);
  });
}

test('the menu opens again in the same place: main is told again', async () => {
  const { m, button } = await withMenuOpen();
  await m.click(m.el('cast')); assert.equal(button(), 'away');
  await m.click(m.el('cast')); await m.tick(50); assert.equal(button(), 200);
});

// Hidden while a TV is still agreeing to play, the button takes the route down with it. It is parked outside the window.
test('AirPlay takes the film from the open menu: following stops, and the button stays parked', async () => {
  const { m, open, button } = await withMenuOpen();
  m.run('enterCasting()'); await m.tick(500);
  assert.deepEqual([open(), button()], [false, -9999]);
});
