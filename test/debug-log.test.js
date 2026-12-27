'use strict';
// The opt-in debug logs (SPRITZ_DEBUG=1) were written to /tmp/spritz-cast.log and /tmp/spritz-torrent.log.
// Windows has no /tmp: the path means \tmp\… on the current drive, which does not exist, every write failed
// inside its try/catch, and nothing was logged on the platform the logs are needed for.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { debugLogPath } = require('../src/main/debug-log');
const { macApp } = require('./helpers/mac-app');

test('the Mac: /tmp, as it always was', () => {
  assert.equal(debugLogPath('spritz-cast.log', { platform: 'darwin', tmpdir: () => '/var/folders/zz/T' }), '/tmp/spritz-cast.log');
  assert.equal(debugLogPath('spritz-torrent.log', { platform: 'darwin' }), '/tmp/spritz-torrent.log');
  assert.equal(debugLogPath('spritz-cast.log', { platform: 'linux' }), '/tmp/spritz-cast.log');
});

test('Windows: the person\'s own temp folder, joined the Windows way on any machine', () => {
  const tmpdir = () => 'C:\\Users\\Ann Lee\\AppData\\Local\\Temp';
  assert.equal(debugLogPath('spritz-cast.log', { platform: 'win32', tmpdir }), 'C:\\Users\\Ann Lee\\AppData\\Local\\Temp\\spritz-cast.log');
  assert.equal(debugLogPath('spritz-torrent.log', { platform: 'win32', tmpdir }), 'C:\\Users\\Ann Lee\\AppData\\Local\\Temp\\spritz-torrent.log');
  // With nothing said it is this machine's temp folder: a folder that is there.
  assert.equal(debugLogPath('x.log', { platform: 'win32' }), path.win32.join(os.tmpdir(), 'x.log'));
});

test('main.js writes its logs there, and names no /tmp path of its own', async (t) => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  assert.ok(!/['"`]\/tmp\//.test(main), 'a fixed /tmp path in main.js writes nowhere on Windows');
  const mac = await macApp(); t.after(mac.end);
  assert.deepEqual([mac.main('CASTLOG'), mac.main('TORRENT_LOG')], ['/tmp/spritz-cast.log', '/tmp/spritz-torrent.log']);
  const win = await macApp({ platform: 'win32', airplay: false }); t.after(win.end);
  assert.deepEqual([win.main('CASTLOG'), win.main('TORRENT_LOG')], [path.win32.join(os.tmpdir(), 'spritz-cast.log'), path.win32.join(os.tmpdir(), 'spritz-torrent.log')]);
});
