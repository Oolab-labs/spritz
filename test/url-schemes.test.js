'use strict';
// magnet: and spritz: links. On the Mac both are declared in the app's Info.plist and claimed at each start, as
// always. On Windows the claim is the registration itself: it writes the scheme's "open" command over whatever
// was there. Done at every start for magnet:, that took magnet links away from the person's torrent program
// each time Spritz was opened, and said nothing. spritz: is Spritz's own and is always written; magnet: only
// where it is nobody's.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { registerSchemes } = require('../src/main/url-schemes');

// Electron's app, as far as links go. handler: the program magnet links go to now ('' for none, 'Spritz' for this app).
function app(opts = {}) {
  const { refuses = false, broken = false } = opts, handler = 'handler' in opts ? opts.handler : '';
  const calls = [];
  return {
    calls,
    setAsDefaultProtocolClient: (...a) => { calls.push(['claim', ...a]); return !refuses; },
    isDefaultProtocolClient: (...a) => { calls.push(['ours?', ...a]); if (broken) throw new Error('registry'); return handler === 'Spritz'; },
    getApplicationNameForProtocol: (url) => { calls.push(['whose?', url]); return handler; }
  };
}
const claims = (a) => a.calls.filter((c) => c[0] === 'claim').map((c) => c.slice(1));
const WINDOWS = { platform: 'win32', argv: ['C:\\Program Files\\Spritz\\Spritz.exe'], execPath: 'C:\\Program Files\\Spritz\\Spritz.exe', cwd: () => 'C:\\Windows\\System32' };

test('the Mac: magnet then spritz, with nothing added, and no questions asked', () => {
  const a = app({ handler: 'Transmission' });
  const done = registerSchemes(a, { platform: 'darwin', argv: ['/Applications/Spritz.app/Contents/MacOS/Spritz'], defaultApp: false });
  assert.deepEqual(a.calls, [['claim', 'magnet'], ['claim', 'spritz']]);
  assert.deepEqual(done, { magnet: true, spritz: true });
  // The same from a checkout: it was the same two calls there.
  const b = app(); registerSchemes(b, { platform: 'darwin', argv: ['/x/electron', '.'], defaultApp: true, execPath: '/x/electron' });
  assert.deepEqual(b.calls, [['claim', 'magnet'], ['claim', 'spritz']]);
});

test('Windows: magnet links that go to another program stay with it', () => {
  for (const handler of ['qBittorrent', 'µTorrent', 'URL:Magnet link', 'Electron']) {
    const a = app({ handler });
    assert.deepEqual(registerSchemes(a, WINDOWS), { magnet: 'left', spritz: true });
    assert.deepEqual(claims(a), [['spritz']], handler + ' keeps its links');
  }
});

test('Windows: magnet links that go nowhere come to Spritz', () => {
  const a = app({ handler: '' });
  assert.deepEqual(registerSchemes(a, WINDOWS), { magnet: 'taken', spritz: true });
  assert.deepEqual(claims(a), [['spritz'], ['magnet']]);
  assert.deepEqual(a.calls.find((c) => c[0] === 'whose?'), ['whose?', 'magnet://']);
});

test('Windows: magnet links that are Spritz\'s already are not written again', () => {
  const a = app({ handler: 'Spritz' });
  assert.deepEqual(registerSchemes(a, WINDOWS), { magnet: 'ours', spritz: true });
  assert.deepEqual(claims(a), [['spritz']]);
});

test('Windows: when it cannot be told whose they are, they are left', () => {
  const broken = app({ broken: true });
  assert.deepEqual(registerSchemes(broken, WINDOWS), { magnet: 'left', spritz: true });
  assert.deepEqual(claims(broken), [['spritz']]);
  // An answer that is not the empty string is not "nobody's".
  for (const odd of [undefined, null, 0, false]) {
    const a = app({ handler: odd });
    assert.deepEqual(registerSchemes(a, WINDOWS).magnet, 'left', String(odd));
    assert.deepEqual(claims(a), [['spritz']]);
  }
  const refused = app({ refuses: true });
  assert.deepEqual(registerSchemes(refused, WINDOWS), { magnet: 'left', spritz: false }, 'Windows refusing the write is not a claim');
});

test('Windows, from a checkout: the link starts electron.exe with this app, not a bare Electron', () => {
  const exe = 'C:\\src\\spritz\\node_modules\\electron\\dist\\electron.exe';
  const a = app({ handler: '' });
  registerSchemes(a, { platform: 'win32', defaultApp: true, execPath: exe, argv: [exe, '.'], cwd: () => 'C:\\src\\spritz' });
  assert.deepEqual(claims(a), [['spritz', exe, ['C:\\src\\spritz']], ['magnet', exe, ['C:\\src\\spritz']]]);
  assert.deepEqual(a.calls.find((c) => c[0] === 'ours?'), ['ours?', 'magnet', exe, ['C:\\src\\spritz']], 'and "is it ours" is asked of the same command');
  // A whole path to the app is kept as it is.
  const b = app(); registerSchemes(b, { platform: 'win32', defaultApp: true, execPath: exe, argv: [exe, 'D:\\apps\\spritz', 'film.mkv'], cwd: () => 'C:\\' });
  assert.deepEqual(claims(b)[0], ['spritz', exe, ['D:\\apps\\spritz']]);
});

test('main.js leaves the links to this module, and asks before the window exists', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  assert.ok(!/app\.setAsDefaultProtocolClient\(/.test(main), 'main.js does not claim a scheme by itself any more');
  const at = main.indexOf("require('./url-schemes').registerSchemes(app, process)");
  assert.ok(at > 0 && at < main.indexOf('  function createMainWindow() {'));
});
