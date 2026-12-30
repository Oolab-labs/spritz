'use strict';
// The whole Mac app: the window (mac-window.js) over the preload over all of main.js, each as shipped. The test is what
// lies outside: mpv, the AirPlay add-on, the TVs, the server they read the film from, Electron and the clock.
//   const m = await macApp(); await m.open(60)            a film plays on the Mac, at 1:00
//   await m.spritz('Den'); await m.ready()                a Spritz TV is picked, and its stream is ready
//   await m.device('Cast TV'); await m.castAnswers()      Google Cast is picked, and the TV takes the film (or not: an Error)
//   m.screens()                                           who is playing the film now
//   m.main('castEngine')                                  a look inside main.js
// The app is the Mac's, on whatever computer the suite runs: AirPlay and the Mac's menus are part of what is tested.
// macApp({ platform: 'win32' }) is the Windows app instead, for a test that plays real files of a Windows computer:
// a path there starts with a drive ("C:\…"), and by the Mac's rule that is not a file on this computer at all.
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), { EventEmitter } = require('events');
const { macWindow } = require('./mac-window');
const ROOT = path.join(__dirname, '../..'), MAIN = path.join(ROOT, 'src/main');
const LENGTH = 3000;
const PLAYLIST = ['#EXTM3U', ...Array.from({ length: LENGTH / 5 }, (_, i) => '#EXTINF:5.0,\nseg' + i + '.ts')].join('\n');
const clone = (v) => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
// Whatever a stand-in does not define is a function that does nothing.
const loose = (o) => new Proxy(o, { get: (t, k) => k in t ? t[k] : typeof k === 'symbol' || k === 'then' ? undefined : () => undefined });
const beat = async (n = 12) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const soon = (f) => setImmediate(() => setImmediate(f));

// mpv takes a command at once; its clock and its events follow only when it has done it.
function pretendMpv(opens, tracks) {
  let say = () => {};
  const film = { file: null, paused: false, at: 0 }, set = {};
  const prop = (name, value) => say({ type: 'property-change', name, value });
  const end = () => { if (film.file) { say({ type: 'end-file', reason: 2 }); prop('time-pos', null); } Object.assign(film, { file: null, at: 0 }); };
  const pause = (v) => { if (film.paused !== v) { film.paused = v; prop('pause', v); } };
  const seek = (at) => { if (film.file) { film.at = at; prop('time-pos', at); } };
  return { film, seek, set, size: (w, h) => { prop('dwidth', w); prop('dheight', h); },
    attachTestSurface() {}, startPlayer: () => ({}), detach() {}, mediaStats: () => null, setEventListener: (f) => { say = f; },
    playerStat: () => ({ timePos: film.at, duration: film.file ? LENGTH : 0, paused: film.paused, aid: set.aid === undefined ? '1' : String(set.aid), sid: 'no' }),
    setProperty(name, value) { set[name] = value; if (name === 'pause') soon(() => pause(value)); if (name === 'time-pos') soon(() => seek(value)); },
    command(name, url, _how, _index, opts) {
      if (name === 'stop') soon(end);
      if (name === 'loadfile') opens(() => {
        end(); pause(/pause=yes/.test(opts)); film.file = url; delete set.aid; // every file opens on its first audio track (load-opts.js)
        say({ type: 'file-loaded' }); prop('duration', LENGTH); prop('seekable', true);
        prop('track-list', JSON.stringify(tracks || [{ type: 'audio', id: 1, lang: 'en', selected: true }, { type: 'audio', id: 2, lang: 'fr' }]));
        seek(Number((/start=\+([\d.]+)/.exec(opts) || [0, 0])[1]));
      });
    }
  };
}

// One hidden player, which AirPlay takes over. Its clock is heard when it jumps and while it plays.
function pretendAirplay() {
  let hear = () => {};
  const air = { item: null, at: 0, plays: false, on: false, broken: false }; // broken: its film never plays, so it has no clock
  const tick = () => { if (air.item && !air.broken) hear({ type: 'time', cur: air.at, dur: LENGTH }); };
  const empty = () => { Object.assign(air, { item: null, plays: false }); if (air.on) { air.on = false; soon(() => hear({ type: 'external', active: false })); } };
  return { air, tick, hear: (e) => hear(e),
    setEventListener: (f) => { hear = f; }, attachPicker() {}, updatePickerRect() {}, openPicker: () => true, setVolume() {}, mediaTracks: () => null, selectMedia() {},
    rejoinRoute() { air.plays = true; soon(() => { air.on = !!air.item; hear({ type: 'external', active: true }); }); }, // the TV macOS still has selected
    prepare(url, at) { empty(); Object.assign(air, { item: url, at: at || 0 }); soon(() => { tick(); hear({ type: 'status', value: 1 }); }); },
    play() { air.plays = true; }, pause() { air.plays = false; }, seek(t) { air.at = t; soon(tick); }, stopAirplay: empty, stat: () => ({ cur: air.at }) };
}

async function macApp({ file = '/Film.mkv', torrent = {}, audio = null, tracks = null, platform = 'darwin', airplay: withAirplay = platform !== 'win32', screen: display = { width: 1920, height: 1080 } } = {}) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mac-app-')), timers = [];
  let now = Date.UTC(2026, 0, 1);
  const later = (fn, ms = 0, every = 0) => { const t = { fn, at: now + ms, every, unref: () => t, ref: () => t }; timers.push(t); return t; };
  const clear = (t) => { if (t) t.dead = true; };
  class Clock extends Date { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } }
  const held = { what: null, go: null, spritz: null }; // what waits for the test: see hold() and ready()
  const mpv = pretendMpv((go) => { if (held.what === 'mpv') held.go = go; else soon(go); }, tracks), airplay = pretendAirplay(), { film } = mpv, { air } = airplay;

  // Google Cast and DLNA. A TV answers a LOAD when the test says so, and says nothing more once it is told to stop.
  const pretendTv = () => Object.assign(new EventEmitter(), { told: [], where: null, url: null, answer: null, on_: false,
    load(where, media, cb) { tvLoad(this, where, media, cb); }, stop() { if (this.where) this.told.push('stop'); Object.assign(this, { where: null, url: null, answer: null, on_: false }); } });
  const tvLoad = (tv, where, media, cb) => { tv.told.push('load ' + (media.startSec === undefined ? media.currentTime : media.startSec)); Object.assign(tv, { where, url: media.url, length: media.duration, answer: cb }); };
  const idle = { discoveryState: () => ({ phase: 'idle' }), tracks: () => null, capsFor: () => ({}) };
  const tv = Object.assign(pretendTv(), idle, { connectedHost: () => tv.where });
  const dl = Object.assign(pretendTv(), idle, { at: 0, asked: false, position: (cb) => { dl.asked = true; cb(dl.on_ ? { cur: dl.at, dur: LENGTH } : null); }, transportState: (cb) => cb(dl.on_ ? 'PLAYING' : null) });

  // The server main shares between AirPlay, Google Cast and DLNA. A Spritz TV's cast has one of its own (streams).
  const served = new Set(), streams = [], made = []; // made: [how, from what] for every stream the shared server was asked for
  let refuses = null; // the Spritz TV that takes no film, or 'cast' or 'dlna': no stream can be made for it
  const lanserver = Object.assign((opts) => {
    if (!opts.onAirplayHlsGone) {
      const t = { open: true, teardown() { t.open = false; }, vodEpoch: () => null, airplayMediaPlaylist: () => null, avCompatible: () => true };
      // With `audio`, the track is chosen as lanserver chooses it (receiver-audio-plan.js), from what main asked for.
      t.serveHls = t.prepareCast = (f, cb, o) => {
        t.asked = { file: f, opts: o || {} };
        held.spritz = () => {
          if (!audio) return cb('http://mac/tv/film', [], { audio: [] });
          const plan = require(path.join(MAIN, 'receiver-audio-plan')).selectSourceAudio({ audio }, t.asked.opts.audioTrack, t.asked.opts.audioHint, t.asked.opts.audioLang);
          t.audio = plan.index; cb('http://mac/tv/film' + streams.indexOf(t), [], { audio: plan.catalog, selectedAudio: plan.index });
        };
        return () => {};
      };
      streams.push(t); return loose(t);
    }
    let origin = 0;
    const HLS = 'http://mac/hls/film.m3u8';
    const give = (what, url, cb, ...rest) => { const go = () => { if (refuses === what) return cb(null); served.add(url); cb(url, ...rest); }; if (held.what === what) held.go = go; else setImmediate(go); };
    const hlsGone = () => { if (served.delete(HLS)) opts.onAirplayHlsGone(); };
    const asked = (how, f) => { made.push([how, f]); };
    return loose({ serveVod: (f, _o, cb) => { asked('serveVod', f); cb(null); }, serveHls: (f, cb) => { asked('serveHls', f); give('hls', HLS, cb, []); }, prepareCast: (f, cb) => { asked('prepareCast', f); give('file', 'http://mac/file/film.mp4', cb, []); },
      serve: (f, cb) => { asked('serve', f); give('dlna', 'http://mac/file/film.mkv', cb); },
      serveDlna: (url, _type, cb) => { asked('serveDlna', url); give('dlna', 'http://mac/dlna/' + url.split('/').pop(), cb); }, // a torrent's film, as it is
      serveMkv: (f, o, cb) => { asked('serveMkv', f); origin = o.startSec; give('cast', 'http://mac/mkv/film', cb, [], [], 0, LENGTH, []); }, castOrigin: () => origin, castMime: () => 'video/mp4', vodEpoch: () => null, vodLogical: null, vodSourceDuration: null,
      airplayMediaPlaylist: () => served.has(HLS) ? PLAYLIST : null, avCompatible: () => true, lanAddress: () => 'mac', hasLiveCastStream: () => false, holdReadyAirplayPrep: () => () => {}, retireReceiverHls: hlsGone, cancelActive() { hlsGone(); served.clear(); } });
  }, { receiverSubPick: () => null });

  // Spritz TVs. As the real service (receiver-service.js), a Stop also clears the server it was given.
  const told = [], tvs = { den: { name: 'Den' }, lounge: { name: 'Lounge' } };
  let serviceLan = null, service = null;
  const list = () => Object.entries(tvs).map(([id, t]) => ({ id, name: t.name, status: t.offline ? 'offline' : 'online', playback: t.playback || null }));
  const svc = loose(Object.assign(new EventEmitter(), { targets: list, pending: () => [], profile: () => ({}), subtitleSelection: () => 'off',
    play(id, plan) { if (refuses === id) return { ok: false, why: 'receiver is not connected' }; told.push([id, 'load', plan.startSec]); Object.assign(tvs[id], { film: plan.mediaId, on: true }); return { ok: true }; },
    command(id, what) { if (/^(play|pause|stop|seek)$/.test(what)) told.push([id, what]); if (what === 'stop') { tvs[id].on = false; serviceLan.cancelActive(); } return { ok: true }; } }));

  const on = {}, handle = {}, listeners = {};
  class Win extends EventEmitter {
    constructor() { super(); this.webContents = loose(Object.assign(new EventEmitter(), { session: loose({}), send: (channel, p) => { const c = clone(p); setImmediate(() => (listeners[channel] || []).forEach((h) => h({}, c))); } })); return loose(this); }
    static getAllWindows() { return []; } isDestroyed() { return false; }
  }
  const area = { x: 0, y: 0, width: 1920, height: 1080 }, past = {}, prefs = {};
  const fake = {
    electron: { BrowserWindow: Win, ipcMain: { on: (n, f) => { on[n] = f; }, handle: (n, f) => { handle[n] = f; } }, Menu: loose({}), shell: loose({}), dialog: loose({}), clipboard: loose({}), powerSaveBlocker: loose({ start: () => 1 }),
      screen: loose({ getAllDisplays: () => [{ workArea: area, bounds: area }], getDisplayMatching: () => ({ bounds: display, scaleFactor: display.scale || 1 }) }), app: loose(Object.assign(new EventEmitter(), { commandLine: loose({}), requestSingleInstanceLock: () => true, getPath: () => data, getVersion: () => '0', isReady: () => true, whenReady: () => Promise.resolve() })) },
    './torrent': () => loose({ registerProducer: () => null, completeFile: () => null, ensureIndexForCast: (go) => { go(); }, ...torrent }), './lanserver': lanserver, './cast': () => loose(tv), './dlna': () => loose(dl), './receiver-service': (opts) => { serviceLan = opts.lan; service = opts; return svc; },
    './history': () => loose({ get: (k) => past[k] || null, save: (src, pos, dur) => { past[src] = { src, pos, dur }; }, recents: () => [], getPref: (k) => prefs[k] || null, setPref: (k, p) => { prefs[k] = Object.assign({}, prefs[k], p); } }),
    './device-memory-store': () => loose({ keyFor: () => null, profileFor: (_k, c) => c }), './computer-name': { computerName: async () => 'Mac' }, './mpv-log': { createMpvLog: () => ({ handle: () => false }) },
    './credits': { createWatcher: () => () => {}, find: async () => null, onThisMac: async () => false }, child_process: { spawn() { throw new Error('no programs in a test'); } }
  };
  // AirPlay and Now Playing are the Mac's own. Their add-ons are not built for Windows, and main.js learns that here as
  // it does there: by failing to load them.
  // main.js asks local-path.js what a file on this computer looks like. The module answers for the machine the suite runs on;
  // here it answers for the platform the app is told it is on, so that a Windows path is a file on any of them.
  if (platform !== 'darwin') for (const name of ['local-path', 'source-path']) fake['./' + name] = Object.fromEntries(Object.entries(require(path.join(MAIN, name))).map(([k, f]) => [k, (s) => f(s, platform)]));
  const macOnly = (addon) => { if (platform === 'win32') throw new Error('this add-on is not built for Windows'); return addon; };
  const addons = [[/mpv_render\.node$/, () => mpv], [/airplay\.node$/, () => { if (!withAirplay) throw new Error('no AirPlay add-on'); return macOnly(airplay); }], [/nowplaying\.node$/, () => macOnly({})]];
  const ctx = { console: { log() {}, warn() {}, error() {} }, Buffer, URL, URLSearchParams, setImmediate, queueMicrotask, Date: Clock, __dirname: MAIN, module: { exports: {} },
    process: { env: {}, argv: [], platform, arch: 'arm64', versions: {}, on() {}, resourcesPath: '/none' },
    setTimeout: (f, ms) => later(f, ms), setInterval: (f, ms) => later(f, ms, Math.max(1, ms)), clearTimeout: clear, clearInterval: clear,
    require: (n) => { const addon = addons.find(([re]) => re.test(n)); return addon ? addon[1]() : fake[n] || require(n.startsWith('.') ? path.join(MAIN, n) : n); } };
  vm.createContext(ctx);
  // main.js keeps everything in one block, so the look inside is added at the end of it.
  const source = fs.readFileSync(path.join(MAIN, 'main.js'), 'utf8'), last = source.lastIndexOf('}');
  vm.runInContext(source.slice(0, last) + ';module.exports = (what) => eval(what);' + source.slice(last), ctx, { filename: 'main.js' });
  await beat();

  let api = null;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'src/preload/preload.js'), 'utf8'), { process: { platform }, require: () => ({ webUtils: {}, contextBridge: { exposeInMainWorld: (_n, a) => { api = a; } }, ipcRenderer: {
    send: (n, p) => { const c = clone(p); setImmediate(() => { if (on[n]) on[n]({}, c); }); },
    invoke: (n, p) => { const c = clone(p); return new Promise((done) => setImmediate(done)).then(() => handle[n] ? handle[n]({}, c) : undefined).then(clone); },
    on: (n, h) => (listeners[n] = listeners[n] || []).push(h), removeListener() {} } }) });
  const answers = {}, hears = [];
  // Functions are what the window may call; an object holds more of them. Anything else on the bridge (platform, a string) is a plain value.
  (function walk(o, at) { for (const [k, v] of Object.entries(o)) { if (v && typeof v === 'object') walk(v, at + k + '.'); else if (typeof v !== 'function') continue; else if (/^on[A-Z]/.test(k)) hears.push([at + k, v]); else answers[at + k] = v; } })(api, '');
  answers.platform = api.platform; // the window is told which computer it is on by the preload, as shipped
  const m = macWindow(answers);
  for (const [name, listen] of hears) listen((p) => { m.emit(name, p); });

  const settle = () => beat(30), then = (f) => async (...a) => { f(...a); await settle(); };
  const row = (box, name) => m.el(box).querySelectorAll('li.cast-dev').find((li) => li.textContent.includes(name));
  const pass = async (ms) => {
    for (const end = now + ms; now < end;) {
      now += 100;
      for (const t of timers.slice()) if (!t.dead && t.at <= now) { if (t.every) t.at = now + t.every; else t.dead = true; t.fn(); }
      const on = (at) => Math.round(at * 10 + 1) / 10;
      if (film.file && !film.paused) mpv.seek(on(film.at));
      if (air.item && air.plays) { air.at = on(air.at); if (now % 500 === 0) airplay.tick(); }
      if (dl.on_) dl.at = on(dl.at);
      await beat(3); await m.tick(100); // the window hears of it before its own clock moves on
    }
    await settle();
  };
  // A TV needs a second to say whether it takes the film.
  const answer = (t) => async (err) => { await pass(1000); const cb = t.answer; t.answer = null; if (cb) { t.on_ = !err; cb(err || null); } await settle(); };
  const app = Object.assign(m, { film, mpvSet: mpv.set, filmSize: mpv.size, air, tv, dl, told, tvs, streams, made, svc, pass, settle, prefs,
    // The remote on a Spritz TV: an audio track picked there, by its place in the film.
    tvAudio: then((id, index) => { service.onSelectTrack(id, { mediaId: tvs[id].film, epoch: null, kind: 'audio', trackId: 'source-audio-' + index }); }),
    main: (what) => ctx.module.exports(what), served, // what the shared server holds, by address
    screens: () => [!!film.file && !film.paused && 'Mac', ...Object.values(tvs).map((t) => t.on && t.name), tv.on_ && 'Google Cast', dl.on_ && 'DLNA', air.on && !!air.item && !air.broken && 'AirPlay'].filter(Boolean),
    open: async (at) => { m.run('routeSource(' + JSON.stringify(file) + ')'); await settle(); await pass(1500); await m.tick(200); mpv.seek(at); await settle(); }, // the window repaints its clock ten times a second at most
    spritz: async (name) => { await m.click(row('receiver-list', name)); await settle(); },
    ready: then(() => { const go = held.spritz; held.spritz = null; if (go) go(); }),
    refuse: (what) => { refuses = what; },
    plays: then((id, currentTime, paused = false) => {
      const p = { mediaId: tvs[id].film, epoch: null, state: paused ? 'paused' : 'playing', paused, currentTime, durationSec: LENGTH };
      tvs[id].playback = p; svc.emit('targets', list()); svc.emit('position', { receiverId: id, ...p });
    }),
    // A TV drops off the network (its connection is gone; what it last said stands), and comes back.
    drops: then((id) => { tvs[id].offline = true; svc.emit('targets', list()); }),
    returns: then((id) => { tvs[id].offline = false; svc.emit('targets', list()); }),
    empties: then((id, more) => { tvs[id].playback = { mediaId: null, epoch: null, state: 'idle', currentTime: null }; svc.emit('playback-stopped', { receiverId: id, ...more }); svc.emit('targets', list()); }),
    device: async (name) => { await m.click(m.el('menu-cast').querySelectorAll('li.cast-dev').find((li) => li.textContent.includes(name) && !li.classList.contains('receiver-dev'))); await settle(); await m.tick(200); },
    // Until release(), main waits for the stream it makes for 'cast' or 'dlna', or mpv for the film it opens ('mpv').
    hold: (what) => { held.what = what; }, release: then(() => { const { go } = held; Object.assign(held, { what: null, go: null }); if (go) go(); }),
    castAnswers: answer(tv), dlnaAnswers: answer(dl),
    castPlays: then((at) => { if (tv.on_) tv.emit('status', { playerState: 'PLAYING', currentTime: at - (m.main('castMkv') ? m.main('lan.castOrigin()') : 0) }); }),
    dlnaPlays: async (at) => { dl.asked = false; for (let i = 0; i < 20 && !dl.asked; i++) { dl.at = at; await pass(100); } }, // until main asks
    // The AirPlay sheet is open for two seconds, in which the hidden player runs, and then a TV takes it.
    airplayOn: async () => { air.plays = true; await pass(2000); if (air.item) air.on = true; airplay.hear({ type: 'external', active: true }); await settle(); },
    airplayPlays: then((at) => { if (air.item) { air.at = at; airplay.tick(); } }),
    airplayFails: async () => { airplay.hear({ type: 'error', message: 'playback failed' }); await pass(6000); },
    end: () => fs.rmSync(data, { recursive: true, force: true })
  });
  tv.emit('devices', [{ name: 'Cast TV', host: 'cast-1' }]); dl.emit('devices', [{ name: 'Dlna TV', location: 'http://dlna-1/d.xml' }]); svc.emit('targets', list());
  await settle();
  return app;
}

module.exports = { macApp, LENGTH };
