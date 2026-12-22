'use strict';
// A DLNA load can take many seconds against a slow LG (Stop, SetAVTransportURI, Play — each with its
// own SOAP budget, plus a grace check when Play times out). Its callback only checked loadGen, which
// changes when the SOURCE changes. Stopping the cast, picking the TV again, or moving to another engine
// leaves loadGen alone, so the stale callback still ran: a late success sent 'started' and started the
// status poll while main was back on mpv, and a late failure ran resumeLocalFromDlna and reloaded the
// file on the Mac a second time — on top of the newer cast that had already won.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

function harness() {
  const handlers = {}, sent = [], loads = [], dlnaLoads = [], resolves = [];
  let polls = 0;
  const ctx = {
    castEngine: 'mpv', loadGen: 1, mpvLastUrl: '/film.mkv', lastAvTime: 42, lastCastTitle: 'Film',
    externalSubs: [], castMkv: null, apAddon: null, dlnaLocation: null, receiverPlan: null, pendingReceiverOperation: null,
    ipcMain: { on: (ch, fn) => { handlers[ch] = fn; } },
    send: (ch, m) => sent.push(Object.assign({ ch }, m)),
    setEngine: (e) => { ctx.castEngine = e; },
    captureTracks() {}, dlnaLocalPath: () => null, safeFileSize: () => 0, mpvDur: () => 100, mpvPos: () => 0,
    dlnaContentType: () => 'video/x-matroska', loadOpts: () => ({}),
    resolveDlna: (url, cb) => resolves.push(cb),
    castFailedLocal: (wasCasting, ch, msg) => { ctx.setEngine('mpv'); ctx.send(ch, { type: 'error', message: msg }); },
    mpvAddon: { command: (...a) => { if (a[0] === 'loadfile') loads.push(a); } },
    cast: { stop() {} },
    dlna: { load: (loc, media, cb) => dlnaLoads.push(cb), stop() {} },
    startDlnaPoll: () => { polls++; }, stopDlnaPoll() {}, filmOpened() {},
    lan: { serveSubtitleForDlna: (p, cb) => cb(null) }
  };
  vm.createContext(ctx);
  vm.runInContext(
    slice('  const isCasting = ', '  function setCastable(') +
    slice('  function resumeLocalFromDlna()', '  // ---- Spritz Receiver') +
    slice("  ipcMain.on('dlna:load'", '  // The on-disk path') +
    slice("  ipcMain.on('dlna:stop'", '\n') + '\nthis.beginCast = beginCast;', ctx);
  return { ctx, handlers, sent, loads, dlnaLoads, resolves, polls: () => polls,
    pick: () => { handlers['dlna:load'](null, { location: 'http://tv/desc.xml' }); resolves.at(-1)('http://mac/film.mkv'); },
    stop: () => handlers['dlna:stop']() };
}

test('a load the user stopped does not report started or poll when the TV answers late', () => {
  const h = harness();
  h.pick();
  assert.equal(h.ctx.castEngine, 'dlna');
  h.stop();
  assert.equal(h.ctx.castEngine, 'mpv');
  assert.equal(h.loads.length, 1, 'Stop resumes the Mac once');
  h.dlnaLoads[0](null); // the slow TV finally answers Play OK
  assert.equal(h.ctx.castEngine, 'mpv');
  assert.ok(!h.sent.some((m) => m.type === 'started'), 'sent started for a cast the user stopped');
  assert.equal(h.polls(), 0, 'polled a TV main no longer casts to');
});

test('a stopped load that fails late does not reload the Mac a second time', () => {
  const h = harness();
  h.pick();
  h.stop();
  h.dlnaLoads[0](new Error('Play timed out'));
  assert.equal(h.loads.length, 1, 'mpv reloaded twice');
  assert.ok(!h.sent.some((m) => m.type === 'error'), 'error shown for a cast the user already stopped');
});

test('picking the TV again: the first load failing late does not undo the second', () => {
  const h = harness();
  h.pick();
  h.pick();                 // user picks the TV again while the first load is still waiting
  h.dlnaLoads[1](null);     // the second load wins
  assert.equal(h.ctx.castEngine, 'dlna');
  assert.equal(h.polls(), 1);
  h.dlnaLoads[0](new Error('Play timed out')); // the first one gives up afterwards
  assert.equal(h.ctx.castEngine, 'dlna', 'stale failure pulled the live cast back to mpv');
  assert.equal(h.loads.length, 0, 'stale failure loaded the file on the Mac while the TV plays it');
});

test('another engine claiming the cast during the DLNA resolve stops the DLNA load from starting', () => {
  const h = harness();
  h.handlers['dlna:load'](null, { location: 'http://tv/desc.xml' });
  h.ctx.beginCast();        // e.g. the user picks a Chromecast while the DLNA URL is still resolving
  h.resolves[0]('http://mac/film.mkv');
  assert.equal(h.dlnaLoads.length, 0, 'DLNA load sent to the TV after another engine took over');
  assert.equal(h.ctx.castEngine, 'pending');
});
