'use strict';

// Electron 43–45 API changes that reach Spritz (docs/breaking-changes.md upstream):
//  - 44: main-process clipboard.readText() returns a Promise. The old sync IPC handler checked
//    `typeof t === 'string'`, so after the upgrade it silently returned '' and magnet auto-paste died.
//  - 43: dialog.showOpenDialog without defaultPath always opens in Downloads and the OS no longer
//    remembers the last folder, so Spritz has to remember it.

const { test } = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const src = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

test('the pre-45 handler loses an async clipboard (the bug this guards against)', async () => {
  const asyncClipboard = { readText: () => Promise.resolve('magnet:?xt=urn:btih:abc') };
  const t = asyncClipboard.readText();
  const oldHandlerResult = typeof t === 'string' ? t.slice(0, 8192) : '';
  assert.strictEqual(oldHandlerResult, '');
});

test('readClipboardText reads both the sync (≤43) and the Promise (≥44) clipboard', async () => {
  const { readClipboardText } = require('../src/main/clipboard-text');
  assert.strictEqual(await readClipboardText({ readText: () => Promise.resolve('magnet:?xt=1') }), 'magnet:?xt=1');
  assert.strictEqual(await readClipboardText({ readText: () => 'https://x.test/a' }), 'https://x.test/a');
});

test('readClipboardText caps length and never throws', async () => {
  const { readClipboardText } = require('../src/main/clipboard-text');
  assert.strictEqual((await readClipboardText({ readText: async () => 'a'.repeat(20000) })).length, 8192);
  assert.strictEqual(await readClipboardText({ readText: async () => { throw new Error('denied'); } }), '');
  assert.strictEqual(await readClipboardText({ readText: () => { throw new Error('denied'); } }), '');
  assert.strictEqual(await readClipboardText({ readText: async () => 42 }), '');
  assert.strictEqual(await readClipboardText(null), '');
});

test('the clipboard IPC is async end to end: handle in main, invoke in preload, await in renderer', () => {
  const main = src('src/main/main.js'), preload = src('src/preload/preload.js'), renderer = src('src/renderer/renderer.js');
  assert.match(main, /ipcMain\.handle\('clipboard:readText'/);
  assert.doesNotMatch(main, /ipcMain\.on\('clipboard:readText'/);
  assert.match(preload, /ipcRenderer\.invoke\('clipboard:readText'\)/);
  assert.doesNotMatch(preload, /sendSync\('clipboard:readText'\)/);
  assert.match(renderer, /async function clipboardSource\(\)/);
  assert.match(renderer, /await soda\.readClipboard\(\)/);
});

test('the Open URL button, which passes its click event, does not paste the event', () => {
  const renderer = src('src/renderer/renderer.js');
  assert.match(renderer, /openUrlBtn\.addEventListener\('click', showUrlModal\)/, 'the listener this guards');
  const body = renderer.slice(renderer.indexOf('function showUrlModal('), renderer.indexOf('function hideUrlModal('));
  const el = () => ({ value: 'x', classList: { remove() {}, contains: () => false }, focus() {}, select() {} });
  const fn = new Function('urlModal', 'urlInput', 'urlReferer', 'clipboardSource', 'closeMenus',
    body.slice(0, body.indexOf('// When the window regains focus')) + '; return showUrlModal;');
  const input = el();
  const open = fn(el(), input, el(), () => new Promise(() => {}), () => {});
  open({ type: 'click' });
  assert.strictEqual(input.value, '', 'an Event is not a clipboard value');
  open('magnet:?xt=urn:btih:abc');
  assert.strictEqual(input.value, 'magnet:?xt=urn:btih:abc');
});

test('the open dialog gets the last-used folder unless the caller chose one', () => {
  const { withDefaultPath } = require('../src/main/open-dir');
  assert.deepStrictEqual(withDefaultPath({ properties: ['openFile'] }, '/Movies'), { properties: ['openFile'], defaultPath: '/Movies' });
  assert.deepStrictEqual(withDefaultPath({ defaultPath: '/Chosen' }, '/Movies'), { defaultPath: '/Chosen' });
  assert.deepStrictEqual(withDefaultPath({}, null), {});
  assert.deepStrictEqual(withDefaultPath(undefined, '/Movies'), { defaultPath: '/Movies' });
});

test('the remembered folder survives a restart and ignores cancels and junk', () => {
  const { createOpenDir } = require('../src/main/open-dir');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-opendir-'));
  const file = path.join(dir, 'last-open-dir.json');
  const a = createOpenDir(file);
  assert.strictEqual(a.get(), null);
  a.remember({ canceled: true, filePaths: ['/Movies/a.mkv'] });
  assert.strictEqual(a.get(), null, 'a cancel changes nothing');
  a.remember({ canceled: false, filePaths: [dir + '/a.mkv', '/elsewhere/b.mkv'] });
  assert.strictEqual(a.get(), dir, 'the first picked file decides');
  assert.strictEqual(createOpenDir(file).get(), dir, 'persisted across instances');
  fs.writeFileSync(file, '{not json');
  assert.strictEqual(createOpenDir(file).get(), null, 'a corrupt file means no memory, not an error');
  fs.writeFileSync(file, JSON.stringify({ dir: path.join(dir, 'gone') }));
  assert.strictEqual(createOpenDir(file).get(), null, 'a folder that no longer exists is forgotten');
});

test('main.js routes the open dialog through the remembered folder', () => {
  const main = src('src/main/main.js');
  assert.match(main, /dialog\.showOpenDialog\(mainWindow, withDefaultPath\(opts, openDir\.get\(\)\)\)/);
  assert.match(main, /openDir\.remember\(res\)/);
});
