'use strict';
// The Help menu on Windows: the same items, in Windows' words, and nothing that opens a folder which is not
// there. The Mac's (test/help-menu.test.js) is unchanged.
const test = require('node:test');
const assert = require('node:assert');
const { helpMenu } = require('../src/main/help-menu');

function deps(over = {}) {
  const calls = [];
  return Object.assign({
    calls, platform: 'win32',
    shell: { openExternal: (u) => calls.push(['openExternal', u]), showItemInFolder: (p) => calls.push(['showItemInFolder', p]), openPath: (p) => calls.push(['openPath', p]) },
    userDataDir: 'C:\\Users\\k\\AppData\\Roaming\\Spritz', logsDir: null,
    exists: () => true, installer: 'C:\\Program Files\\Spritz\\resources\\receiver\\com.spritz.receiver_0.3.2_all.ipk',
    licensesDir: 'C:\\Program Files\\Spritz\\resources\\licenses',
    version: '2.0.0', checkForUpdates: () => calls.push(['checkForUpdates'])
  }, over);
}
const labels = (m) => m.submenu.map((i) => i.label).filter(Boolean);
const find = (m, label) => m.submenu.find((i) => i.label && i.label.startsWith(label));

test('Windows: the file manager is File Explorer', () => {
  assert.deepStrictEqual(labels(helpMenu(deps())), ['Spritz Help', 'Report an Issue…', 'Check for Updates…', 'Show Logs in File Explorer',
    'Show Receiver Installer in File Explorer', 'Show Licenses in File Explorer', 'Spritz 2.0.0']);
});

test('Windows: Show Logs reveals mpv.log in the data folder, joined the Windows way, whatever machine runs this', () => {
  const d = deps(); find(helpMenu(d), 'Show Logs').click();
  assert.deepStrictEqual(d.calls, [['showItemInFolder', 'C:\\Users\\k\\AppData\\Roaming\\Spritz\\mpv.log']]);
  const none = deps({ exists: () => false }); find(helpMenu(none), 'Show Logs').click();
  assert.deepStrictEqual(none.calls, [['openPath', 'C:\\Users\\k\\AppData\\Roaming\\Spritz']], 'no log yet: the folder it will be in');
});

// macOS files a report under ~/Library/Logs/DiagnosticReports for any app that crashes. Windows has no such
// folder for an app that does not collect its own dumps, and the item asked the shell to open a path that
// did not exist: nothing happened. With no folder given there is no item.
test('Windows: no crash-reports item, since there is no folder to show', () => {
  const m = helpMenu(deps());
  assert.strictEqual(find(m, 'Show Crash Reports'), undefined);
  // The separators still sit between groups, not next to each other or at an end.
  const kinds = m.submenu.map((i) => i.type || 'item');
  assert.ok(!kinds.join(',').includes('separator,separator'));
  assert.notStrictEqual(kinds[0], 'separator'); assert.notStrictEqual(kinds[kinds.length - 1], 'separator');
});

test('Windows: the TV installer and the licences open where they are', () => {
  const d = deps(); const m = helpMenu(d);
  find(m, 'Show Receiver Installer').click(); find(m, 'Show Licenses').click();
  assert.deepStrictEqual(d.calls, [['showItemInFolder', d.installer], ['openPath', d.licensesDir]]);
  assert.strictEqual(find(helpMenu(deps({ installer: null })), 'Show Receiver Installer').enabled, false);
  assert.strictEqual(find(helpMenu(deps({ exists: () => false })), 'Show Licenses').enabled, false);
});

test('the Mac, told so on any machine: Finder, its crash reports, and paths joined the Mac way', () => {
  const d = deps({ platform: 'darwin', userDataDir: '/Users/x/Library/Application Support/Spritz', logsDir: '/Users/x/Library/Logs/DiagnosticReports' });
  const m = helpMenu(d);
  assert.deepStrictEqual(labels(m), ['Spritz Help', 'Report an Issue…', 'Check for Updates…', 'Show Logs in Finder', 'Show Crash Reports in Finder',
    'Show Receiver Installer in Finder', 'Show Licenses in Finder', 'Spritz 2.0.0']);
  find(m, 'Show Logs').click(); find(m, 'Show Crash Reports').click();
  assert.deepStrictEqual(d.calls, [['showItemInFolder', '/Users/x/Library/Application Support/Spritz/mpv.log'], ['openPath', '/Users/x/Library/Logs/DiagnosticReports']]);
});
