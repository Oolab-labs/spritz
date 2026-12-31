'use strict';
// What main.js offers a TV, run as written: what each TV played, "Continue watching", its switch in Settings, and the
// answer to what the TV asks for. A real folder of files and a real store; the test is history, ffmpeg and the TV.
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), { EventEmitter } = require('events');
const SRC = path.join(__dirname, '../../src/main'), MAIN = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
const slice = (from, to) => { const a = MAIN.indexOf(from), b = MAIN.indexOf(to, a); if (a < 0 || b <= a) throw new Error('not in main.js: ' + from); return MAIN.slice(a, b); };
const line = (re) => { const m = re.exec(MAIN); if (!m) throw new Error('not in main.js: ' + re); return m[0]; };
const TV = 'lg';

// finishedOf: main's own word on whether a film is over (finished.js), from its place in history. exists: a disk that
// answers late or never, given up on after 1.1 s. told: whether the window has sent the switch in Settings yet.
// hdr: names of films whose first frame says HDR. tonemap: whether this ffmpeg can turn HDR colours. stills: the LAN server's table.
function mac(t, { finishedOf = (h) => require('../../src/main/finished').finishedBy(h, null), exists = null, told = true, hdr = [], tonemap = false, stills = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-offers-')), films = path.join(dir, 'films');
  fs.mkdirSync(films);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const places = new Map(), ipc = {}, on = {}, did = { grabbed: [], big: [], events: [], answers: [], announced: [], ready: [], casting: false };
  // ffmpeg: a small JPEG that says which file and second it is of.
  const spawn = (cmd, args) => {
    const ff = new EventEmitter(); ff.stdout = new EventEmitter(); ff.kill = () => {};
    if (cmd === 'ffprobe') { // "is it an HDR film?": what its first frame says
      setImmediate(() => { ff.stdout.emit('data', Buffer.from('color_transfer=' + (hdr.includes(path.basename(args[args.length - 1])) ? 'smpte2084' : 'bt709') + '\n')); ff.emit('close', 0); });
      return ff;
    }
    const file = args[args.indexOf('-i') + 1];
    if (String(args[args.indexOf('-vf') + 1]).includes('scale=1920:1080')) did.big.push({ film: path.basename(file), turned: /tonemap/.test(args[args.indexOf('-vf') + 1]) }); // the big picture (carry-frame.js grabStill)
    else did.grabbed.push(path.basename(file));
    setImmediate(() => { ff.stdout.emit('data', Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.from(path.basename(file) + '@' + args[args.indexOf('-ss') + 1])])); ff.emit('close', 0); });
    return ff;
  };
  const files = require('../../src/main/recent-files'), load = (n) => (n === './lanserver' ? { canTonemap: () => tonemap } : require(n.startsWith('.') ? path.join(SRC, n) : n));
  const ctx = { require: (n) => (exists && n === './recent-files' ? { ...files, markMissing: (list) => files.markMissing(list, exists, 1100) } : load(n)), path, fs, console, Date, setTimeout, clearTimeout, spawn, FFMPEG: 'ffmpeg', binPath: (n) => n, isCasting: () => did.casting, lan: { stills },
    app: { getPath: () => dir }, ipcMain: { on: (n, f) => { ipc[n] = f; } }, history: { get: (k) => places.get(k) || null },
    finishedOf, maybePrefetchOffer: (c) => did.ready.push(c.key),
    receivers: { on: (n, f) => { on[n] = f; }, targets: () => [{ id: TV }], announceLast: (id, opts) => { did.announced.push((opts && opts.gone) || id); }, command: (_id, _type, a) => did.answers.push([a.state, a.reason, a.req]) },
    send: (_channel, e) => did.events.push([e.key, e.title, e.resume, e.req]) };
  vm.createContext(ctx);
  vm.runInContext([line(/\nconst \{ nextInSeries\b[^\n]*/), line(/\nconst siblingOrder[^\n]*/), slice("  const receiverLast = require('./receiver-last');", "  const deviceMemory = require('./device-memory-store')"),
    slice('  async function siblingsOf(p) {', "  app.on('activate'"), slice("    receivers.on('carryon'", "    receivers.on('track-request-error'"),
    'this.api = { tvOffers, lastStore, all: () => continueOnTv };'].join('\n'), ctx);
  const plain = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v))), { tvOffers, lastStore, all } = ctx.api;
  const m = {
    dir, films, places, did, lastStore, tvOffers,
    file(name) { const p = path.join(films, name); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, ''); return p; },
    // Played on the TV, and left at `pos` of `dur`.
    played(key, { title = path.basename(key), pos = 600, dur = 3000, next = null, pack = null } = {}) {
      ipc['receiver:note-last'](null, { receiverId: TV, key, title, next, pack });
      if (pos === null) places.delete(key); else places.set(key, { src: key, title, pos, dur });
      return key;
    },
    over: (key) => { places.delete(key); lastStore.ended(key); }, // it ran to its end (history:remove, finished)
    setting: (value) => ipc['receiver:continue-setting'](null, { on: value }),
    stillsSetting: (value) => ipc['receiver:stills-setting'](null, { on: value }),
    // The round of big pictures, as the service runs it: [[id, the bytes as text], ...].
    async stills() { const out = []; await tvOffers.stills(TV, (id, bytes) => { out.push([id, bytes.toString('latin1').slice(2)]); return true; }); return out; },
    offer: async () => plain(await tvOffers.offer(TV, all())),
    async pictures() { const out = []; await tvOffers.pictures(TV, (id, frame) => { out.push([id, Buffer.from(frame.split(',')[1], 'base64').toString('latin1').slice(2)]); return true; }); return out; },
    ask: (msg) => on.carryon({ receiverId: TV, req: 7, ...msg })
  };
  if (told) { m.setting(true); did.announced.length = 0; }
  return m;
}
const names = (o) => (o ? [o, ...(o.more || [])].map((x) => x.title) : []);
module.exports = { mac, names, TV };
