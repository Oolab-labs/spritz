'use strict';
// A TV and the Mac it is paired with, both whole: the TV page (tv-page.js), and on the Mac the receiver service, main.js's
// own code for opening a film and sending it, the preload bridge and the window (mac-window.js).
// The test is the viewer, mpv, the connection between the two, and the clock.
const fs = require('fs'), path = require('path'), vm = require('vm'), os = require('os'), assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { tv } = require('./tv-page');
const { macWindow } = require('./mac-window');
const createReceiverService = require('../../src/main/receiver-service');
const R = require('../../src/main/receiver-registry');
const store = require('../../src/main/receiver-store');
const wsf = require('../../src/main/ws-frame');
const read = (file) => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');
const main = read('src/main/main.js'), page = read('webos-receiver/index.html');
const slice = (from, to) => { const a = main.indexOf(from), b = main.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return main.slice(a, b); };
const MAC = [10, 0, 0, 2].join('.'), TV = [10, 0, 0, 50].join('.');
const FILM = '/films/Film.mkv', EPISODES = ['/Show/Show.S01E01.mkv', '/Show/Show.S01E02.mkv', '/Show/Show.S01E03.mkv'];

// main.js from the window's messages to the service. A film's stream is ready when the test says so (`prepared`).
function mainProcess({ lan, storePath, now, offer, toWindow, seekable }) {
  const on = {}, bridge = {}, none = () => {};
  const ctx = {
    process: { env: {} }, console: { log() {}, error() {} }, path, lan, setTimeout: (f, ms) => setTimeout(f, ms).unref(), clearTimeout,
    ipcMain: { on: (name, f) => { on[name] = f; }, handle: (name, f) => { on[name] = f; } }, send: (_, ev) => toWindow(ev),
    require: (n) => n === './lanserver' ? () => ({ teardown() {}, vodEpoch: () => (seekable ? { current: { id: 'e1' } } : null), vodSeek: (sec, done) => { done({ kind: 'in-epoch', localSec: sec }); }, airplayMediaPlaylist: () => '' }) : require(n[0] === '.' ? path.join(__dirname, '../../src/main', n) : n),
    createReceiverService: (o) => (ctx.service = createReceiverService({ ...o, storePath, now, beaconPort: 0, onLog() {} })), app: { getPath: () => '' }, computerName: async () => 'Mac',
    continueOnTv: true, tvOffers: { offer, pictures: async () => {}, forget() {}, request: async () => ({ key: FILM, title: 'Film', resume: true }) }, lastStore: { forget() {} }, history: { flush() {} }, receivers: null, mainWindow: null,
    resolveCastable: (src, done, ...rest) => { if (rest.length) ctx.prepared = done; return none; }, receiverTitle: path.basename, receiverTimelineTransport: () => ({}), presentTargets: (l) => l,
    subLanguage: { pick: () => 'off' }, subDelayFor: () => 0, macAudioOrdinal: () => null, receiverSourceWaiting: () => false, externalSubs: [],
    mpvAddon: { command() {}, setProperty() {} }, mpvGuard: { allowCommand: () => true }, mpvPos: () => 0, mpvLastUrl: null, castEngine: 'mpv', engineLog: [], ENGINE_OK: {}, castMkv: null, apAddon: null,
    castResolveRetry: null, lastAvTime: 0, lastCastPos: 0, lastPlayerState: null, pendingObservation: null, torrentCancelDeferred: false, torrent: { cancel() {} }, cast: { stop() {} }, dlna: { stop() {} },
    seekHold: { clear() {} }, loadOpts: () => '', isTorrentSource: () => false, isCasting: () => false,
    ...Object.fromEntries(['recordErr', 'cancelResolvers', 'setCastable', 'cancelDrop', 'stopDlnaPoll', 'applyHttpHeaders', 'applyStreamCache', 'resolveStream', 'resolveAirplayUrl'].map((n) => [n, none]))
  };
  vm.createContext(ctx);
  vm.runInContext(slice('  // The episode a TV is leaving, kept playable', '  // Default receiver profile for the PRE-RESOLVED') +
    slice('  function setEngine(next, reason) {', '\n  }\n') + '\n  }\n' + slice("  ipcMain.handle('receiver:list'", "  ipcMain.on('dlna:discover'") + slice('  // Where the film is: on the Spritz TV', '  function setCastable(') + slice('  function receiverTransportFor() {', '  function macAudioOrdinal(') +
    slice('  function playToReceiver(', '  function switchReceiverAudio(') + slice('  function startReceivers() {', '  app.whenReady()') +
    slice('  function endCastsForNewSource(', '\n  // ---- player control input') + slice("  ipcMain.on('player:load'", "  ipcMain.on('player:setProperty'") +
    slice("  ipcMain.on('player:command'", "  ipcMain.handle('player:stat'") + '\nstartReceivers();', ctx);
  vm.runInNewContext(read('src/preload/preload.js'), { process: { platform: 'darwin' }, require: () => ({ webUtils: {}, contextBridge: { exposeInMainWorld: (_, api) => Object.assign(bridge, api) },
    ipcRenderer: { on() {}, send: (name, a) => { if (on[name]) on[name](null, a); }, invoke: async (name, a) => (on[name] ? on[name](null, a) : undefined) } }) });
  return { ctx, bridge };
}

// onWire: what an older app would leave out of a message to the TV. seekable: films go out as SPRITZ_VOD_EPOCH sends them.
async function pair(t0, { onWire = (m) => m, seekable = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-pair-')), storePath = path.join(dir, 'pairings.json'), server = new EventEmitter();
  const h = { tv: tv(), mac: null, started: [], heard: [], told: [], line: null, up: true }; // started: films the TV began; heard, told: what reached the Mac, the TV
  const registry = R.emptyRegistry(), { token } = R.confirmPairing(registry, { code: R.beginPairing(registry, { sessionId: 's', receiverId: h.tv.run('RECEIVER_ID'), name: 'TV', platform: 'webos' }).code });
  store.save(storePath, registry);
  const lan = { onServer: (f) => { f(server); return () => {}; }, serverPort: () => 8090, cancelActive() {}, teardown() {}, retireReceiverHls() {}, holdReadyAirplayPrep: () => () => {} };
  const { ctx, bridge } = mainProcess({ lan, storePath, seekable, now: () => h.tv.w.Date.now(), toWindow: (ev) => { if (h.mac) h.mac.emit('receiver.onEvent', ev); },
    offer: async () => ({ title: 'Film', positionSec: 600, durationSec: 1800, at: h.tv.w.Date.now() }) });
  const answers = { 'history.recents': () => [], 'history.get': () => ({ pos: 600, dur: 1800 }), fsSiblings: (p) => { const i = EPISODES.indexOf(p); return { dir: '/Show', files: EPISODES.map((e) => path.basename(e)), index: i, next: EPISODES[i + 1] || null }; } };
  for (const group of ['player', 'receiver']) for (const [k, f] of Object.entries(bridge[group])) if (!/^on[A-Z]/.test(k)) answers[group + '.' + k] = f;
  h.mac = macWindow(answers);
  t0.after(() => { ctx.service.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

  // The TV's side of the network. A line that is cut carries nothing either way, and neither end is told.
  function connect(t) {
    const later = (f, ms) => t.w.setTimeout(f, ms || 1);
    t.w.XMLHttpRequest = function () {
      this.open = (_, url) => { this.there = h.up && new URL(url, 'http://tv').hostname === MAC; };
      this.send = () => later(() => { if (this.there) Object.assign(this, { readyState: 4, status: 200, responseText: '{"spritz":true,"protocol":1,"port":8090}' }).onreadystatechange(); else this.ontimeout(); }, this.there ? 5 : this.timeout);
    };
    t.w.WebSocket = function () {
      const socket = this, end = new EventEmitter(), line = h.line = { cut: !h.up, end, close: () => { if (socket.readyState !== 3) { socket.readyState = 3; socket.onclose({}); } } };
      const over = (f) => later(() => { if (!line.cut) f(); });
      this.readyState = 0;
      this.send = (text) => over(() => { h.heard.push(JSON.parse(text)); end.emit('data', wsf.encodeText(text)); });
      this.close = () => { this.readyState = 2; over(() => end.emit('data', wsf.encode(wsf.OP.CLOSE, ''))); later(line.close); };
      Object.assign(end, { setNoDelay() {}, destroy: () => over(line.close), write: (b) => {
        over(() => {
          if (this.readyState > 1) return;
          if (typeof b === 'string') { this.readyState = 1; this.onopen({}); return; }
          for (const f of wsf.decode(b).frames) if (f.type === 'text') { const m = onWire(JSON.parse(f.text)); h.told.push(m); this.onmessage({ data: JSON.stringify(m) }); }
        });
        return true;
      } });
      over(() => server.emit('upgrade', { url: '/receiver', headers: { upgrade: 'websocket', 'sec-websocket-key': 'k' } }, end, null));
    };
    t.w.started = h.started;
    const a = page.indexOf('function send(type, fields)');
    t.run(page.slice(a, page.indexOf('\n}\n', a) + 2) + 'authed = false; macLinked = false; ownAddress = function (done) { setTimeout(function () { done(' + JSON.stringify(TV) + '); }, 1); };' +
      'var loadFilm = load; load = function (m) { started.push(m.title); loadFilm(m); };');
  }
  h.tv.w.localStorage.setItem(h.tv.run('HOST_KEY'), MAC); h.tv.w.localStorage.setItem(h.tv.run('TOKEN_KEY'), token);
  connect(h.tv);

  const mpv = (ev) => h.mac.emit('player.onEvent', ev);
  Object.assign(h, {
    pass: async (ms) => { for (let left = ms; left > 0; left -= 100) { h.tv.tick(100); await h.mac.tick(100); await h.mac.settle(); } },
    linked: () => h.tv.run('macLinked && authed'),
    // The connection goes and the Mac has not noticed. `seen` false: nor has the TV, which goes on as if all were well.
    drop: async (seen = true) => { h.up = false; h.line.cut = true; if (seen) h.line.close(); await h.pass(500); assert.equal(h.linked(), !seen); },
    macNotices: () => h.line.end.emit('close'),
    back: async () => { h.up = true; h.line.close(); await h.pass(18000); assert.ok(h.linked(), 'the TV is back on its Mac'); },
    // The TV app is closed and opened again: a new page, over what the old one stored.
    reopen: () => {
      const old = h.tv; h.tv = tv();
      h.tv.w.localStorage = old.w.localStorage; h.tv.run('RECEIVER_ID = ' + JSON.stringify(old.run('RECEIVER_ID')));
      connect(h.tv); h.tv.tick(old.w.Date.now() - h.tv.w.Date.now());
    },
    // mpv has the film the window asked for open / its stream for the TV is ready. Nothing to do when the Mac has given it up.
    opened: async () => {
      if (!h.mac.run('filmOpening')) return;
      await mpv({ type: 'file-loaded' });
      for (const [name, value] of [['duration', 1800], ['time-pos', 0], ['pause', false]]) await mpv({ type: 'property-change', name, value });
      await h.pass(200);
    },
    ready: async () => { const done = ctx.prepared; ctx.prepared = null; if (done) done('http://' + MAC + ':8090/film.m3u8', [], { audio: [] }); await h.pass(200); },
    macHome: () => !h.mac.el('home').classList.contains('hidden'),
    tvHome: () => h.tv.run('media.id') === null && h.tv.el('home').style.display !== 'none' && h.tv.el('stage').style.display !== 'block'
  });
  await h.pass(3000);
  assert.ok(h.linked(), 'the TV is connected to its Mac');
  return h;
}
module.exports = { pair, EPISODES };
