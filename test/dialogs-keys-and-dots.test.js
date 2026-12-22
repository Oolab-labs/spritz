'use strict';
// The three dialogs (Settings, Open URL, a torrent's list of files) with the keyboard, and beside the red, yellow and green
// window buttons, which stay in use while one is open. Where things are drawn is checked by build/check-layout.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macWindow } = require('./helpers/mac-window');

async function win() { const m = macWindow({ vpnStatus: { active: false }, 'history.recents': () => [] }); await m.settle(); return m; }
const FILES = [1, 2, 3].map((i) => ({ index: i, name: 'Show.S01E0' + i + '.mkv', length: 1.5e9, playable: true }));
async function withFiles() {
  const m = await win(); m.run("routeSource('magnet:?xt=urn:btih:" + 'a'.repeat(40) + "')"); await m.settle();
  await m.emit('torrent.onMetadata', { files: FILES }); assert.ok(up(m, 'torrent-modal')); return m;
}
const up = (m, id) => !m.el(id).classList.contains('hidden');

test('a file in a torrent is a button: Tab reaches it, and Return picks it', async () => {
  const m = await withFiles(), rows = m.el('torrent-file-list').querySelectorAll('li');
  const buttons = rows.map((li) => li.querySelector('button'));
  assert.ok(buttons.every(Boolean), 'each row holds a button');
  assert.deepEqual([buttons[1].title, buttons[1].type], ['Show.S01E02.mkv', 'button'], 'the full name, when it is cut');
  buttons[1].click(); await m.settle(); // what Return does on a button
  assert.deepEqual([up(m, 'torrent-modal'), m.calls('torrent.selectFile').map(([index]) => index)], [false, [2]]);
});

test('Esc on the list of files does what Cancel does', async () => {
  const [a, b] = [await withFiles(), await withFiles()];
  await a.emit('fullscreen.onChange', true); a.forget(); b.forget(); // Esc would leave full screen, were there no dialog
  await a.key(27, 'Escape'); await b.click(b.el('torrent-cancel'));
  assert.deepEqual([up(a, 'torrent-modal'), up(a, 'home')], [false, true]);
  assert.equal(a.calls('torrent.cancel').length, b.calls('torrent.cancel').length); assert.ok(a.calls('torrent.cancel').length);
  assert.equal(a.calls('fullscreen.toggle').length, 0);
});

test('a click on a window button leaves the cursor in the address field', async () => {
  const m = await win(); await m.emit('menu.onAction', 'open-url');
  const press = { type: 'mousedown', button: 0 }; m.el('wc-min').dispatchEvent(press);
  assert.equal(press.defaultPrevented, true, 'the browser would move the focus to the page, and the next letter typed is a shortcut');
});

test('a TV address being typed is kept when the window closes or Spritz quits', async () => {
  const m = await win(); await m.emit('menu.onAction', 'settings'); assert.ok(up(m, 'settings-modal')); m.forget();
  const field = m.el('set-cast-hosts'); field.focus(); field.value = '192.168.1.20'; // typed: "change" comes only when the field is left
  for (const h of m.w.handlers.filter((x) => x.type === 'beforeunload')) h.fn({ type: 'beforeunload' });
  assert.deepEqual(m.calls('cast.setManualHosts'), [['192.168.1.20']]);
  assert.equal(JSON.parse(m.w.localStorage.getItem('spritz-settings')).castHosts, '192.168.1.20', 'and it is there the next time');
});
