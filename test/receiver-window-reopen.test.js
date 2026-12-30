'use strict';
// Closing the window on macOS leaves the app running (window-all-closed does not quit on darwin) and
// the Dock icon re-creates it. The window 'closed' handler stops the Spritz Receiver service, but
// main.js kept the stopped instance in `receivers`, startReceivers() handed that same dead instance
// back for ever, and 'activate' never started it again: no control channel, no beacon, so the TV app
// could not reconnect until Spritz was quit and reopened (a known problem in the release notes).
// Here the real startReceivers, 'closed' and 'activate' code from main.js runs against the real
// receiver service, with a stand-in for lanserver's onServer seam.
const os = require('os');
const fs = require('fs');
const path = require('path');
process.env.TMPDIR = process.env.TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-reopen-root-'));

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('vm');
const ROOT = process.env.SPRITZ_TEST_APP_ROOT || path.join(__dirname, '..');
const createReceiverService = require(path.join(ROOT, 'src/main/receiver-service'));
const mainSource = fs.readFileSync(path.join(ROOT, 'src/main/main.js'), 'utf8');

function block(head, tail) {
  const start = mainSource.indexOf(head);
  assert.ok(start >= 0, 'main.js: ' + head + ' not found');
  let depth = 0;
  for (let i = start + head.length - 1; i < mainSource.length; i++) {
    if (mainSource[i] === '{') depth++;
    else if (mainSource[i] === '}' && --depth === 0) return mainSource.slice(start, i + 1) + tail;
  }
  throw new Error('unbalanced ' + head);
}

function harness(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-reopen-'));
  const services = [];
  let subscribers = 0, ensured = 0;
  const noop = { teardown() {}, stop() {}, cancel() {} };
  const lan = Object.assign({}, noop, {
    onServer() { subscribers++; return () => { subscribers--; }; },
    ensureServer(cb) { ensured++; cb(); }
  });
  const appHandlers = {}, windowHandlers = {};
  let windows = [];
  const sandbox = {
    path, console: { log() {}, warn() {}, error() {} },
    app: { getPath: () => dir, on: (ev, fn) => { appHandlers[ev] = fn; } },
    BrowserWindow: { getAllWindows: () => windows },
    createReceiverService: (opts) => { const s = createReceiverService(Object.assign({}, opts, { beaconPort: 0 })); services.push(s); return s; },
    lan, cast: noop, dlna: noop, torrent: noop, mpvAddon: null,
    receivers: null, receiverPlan: null, mini: false, prevBounds: null, psbId: -1, rendererReady: true, mainWindow: null,
    send() {}, presentTargets: (list) => list, receiverTimelineTransport: () => ({}), computerName: () => Promise.resolve('Mac'),
    switchReceiverAudio() {}, retireReceiverRequest() {}, rollbackReceiverAudio() {},
    // Stands in for the real createMainWindow: a window whose 'closed' handler is main.js's own.
    createMainWindow: () => {
      const w = { on: (ev, fn) => { windowHandlers[ev] = fn; } };
      windows = [w]; sandbox.mainWindow = w;
      vm.runInContext(block("mainWindow.on('closed', () => {", ');'), sandbox);
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(block('function startReceivers() {', '') + '\n' +
    block("app.on('activate', () => {", ');'), sandbox);
  const close = () => { windows = []; windowHandlers.closed(); };
  t.after(() => { for (const s of services) s.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { sandbox, appHandlers, close, services, counts: () => ({ subscribers, ensured }) };
}

test('closing the window and reopening it from the Dock brings the receiver service back', async (t) => {
  const h = harness(t);
  // Launch: app.whenReady() creates the window, then starts receivers.
  h.sandbox.createMainWindow();
  const first = vm.runInContext('startReceivers()', h.sandbox);
  assert.notEqual(first.confirmPairing('000000').why, 'receiver service not started');
  assert.equal(h.counts().subscribers, 1);

  h.close();
  assert.equal(first.confirmPairing('000000').why, 'receiver service not started',
    'the receiver service kept running after its window closed');
  assert.equal(h.counts().subscribers, 0);

  h.appHandlers.activate();
  const live = vm.runInContext('receivers', h.sandbox);
  assert.ok(live, 'reopening the window left no receiver service at all');
  assert.notEqual(live.confirmPairing('000000').why, 'receiver service not started',
    'the reopened window is served by a stopped receiver service: the TV app cannot reconnect');
  assert.equal(h.counts().subscribers, 1, 'no control channel is attached to the LAN server after reopen');
  assert.equal(h.counts().ensured, 2, 'the LAN server is not brought back up after reopen');
  for (let i = 0; i < 50 && !live.beaconPort(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(live.beaconPort() > 0, 'the discovery beacon is not listening after reopen');
  assert.equal(vm.runInContext('startReceivers()', h.sandbox), live);
});
