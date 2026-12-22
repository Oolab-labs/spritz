'use strict';
// Five wrong codes use a pairing code up. The TV went on showing it, the prompt on the Mac vanished without a word, and
// from then on even the right code failed. Now the TV is sent a new one by itself and the Mac says so, but only twice per
// connection: each code is five more guesses, so after that someone has to ask for one on the TV.
// The whole Mac window, main's own handler, the real receiver service and whole TV pages run here, on real sockets.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto'), fs = require('fs'), http = require('http'), os = require('os'), path = require('path'), vm = require('vm');
const { tv } = require('./helpers/tv-page');
const { macWindow } = require('./helpers/mac-window');
const proto = require('../src/main/receiver-protocol');
const R = require('../src/main/receiver-registry');
const createReceiverService = require('../src/main/receiver-service');

const MAIN = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const NO_MATCH = 'Code didn’t match. Check the TV for the current one.';
const NEW_CODE = 'Too many tries. Your TV now shows a new code.';
const ASK_THERE = 'Too many tries. Choose Get a new code on the TV.';
const until = async (what, fn) => {
  for (let i = 0; i < 300; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 10)); }
  throw new Error('timed out waiting for ' + what);
};

async function home(t, fn) {
  let last = 1000; t.mock.method(crypto, 'randomInt', () => ++last); // the codes are 1001, 1002, … so 0000 is always wrong
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-codes-'));
  const server = http.createServer((req, res) => res.end());
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const mac = createReceiverService({ storePath: path.join(dir, 'r.json'), beaconPort: 0, lan: { onServer(f) { f(server); return () => {}; } } });
  mac.start();
  const handlers = {}, socks = [];
  vm.runInNewContext(MAIN.slice(MAIN.indexOf("ipcMain.handle('receiver:pair'"), MAIN.indexOf("ipcMain.handle('receiver:forget'")),
    { ipcMain: { handle: (name, f) => { handlers[name] = f; } }, startReceivers: () => mac });
  const w = macWindow({ 'receiver.list': () => mac.targets(), 'receiver.pending': () => mac.pending(), 'receiver.pair': (code) => handlers['receiver:pair'](null, { code }) });
  await w.settle();
  mac.on('targets', (targets) => w.emit('receiver.onEvent', { type: 'targets', targets }));
  mac.on('pairing', (pending) => w.emit('receiver.onEvent', { type: 'pairing', pending }));
  const seen = (id) => !w.el(id).closest('.hidden');
  const h = {
    // A TV that has never been paired: what the Mac says goes to its page, what the page says goes to the Mac.
    async plug(name = 'LG') {
      const page = tv(), sock = new WebSocket('ws://127.0.0.1:' + server.address().port + '/receiver');
      let sid = null; socks.push(sock);
      page.run("NAME = '" + name + "'; authed = false; setConn(false, null)");
      page.sent.push = (m) => { sock.send(proto.serialize(proto.envelope(m[0], sid, m[1]))); return Array.prototype.push.call(page.sent, m); };
      const set = {
        page, heard: [],
        code: () => page.el('codebar').style.display === 'none' ? null : page.el('code').textContent, // null: no code on screen
        says: () => page.el('pairhint').textContent,
        asked: () => page.sent.filter((m) => m[0] === 'pair.request').length,
        paired: () => page.run('authed'),
        shows: async (what, code) => { await until(what, () => set.code() === code); await w.settle(); }
      };
      sock.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'hello') sid = m.sid; set.heard.push(m); page.msg(m); };
      await set.shows('the first code', String(last + 1));
      return set;
    },
    async type(code, times = 1, field = 'home-code') {
      for (let i = 0; i < times; i++) { w.el(field).value = code; w.el(field).dispatchEvent({ type: 'input' }); await w.settle(); }
    },
    asks: () => seen('home-pair') ? w.el('home-pair-name').textContent : null, // the TV the form is about; null: no form
    async openCastMenu() { w.run("routeSource('/Film.mkv')"); await w.settle(); await w.click(w.el('cast')); }, // it is in the player
    says: (error = 'home-pair-error') => seen(error) ? w.el(error).textContent : null
  };
  try { await fn(h); } finally {
    socks.forEach((s) => { s.onmessage = null; s.close(); }); mac.stop();
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

for (const [where, field, error] of [['the home screen', 'home-code', 'home-pair-error'], ['the cast menu', 'receiver-code', 'receiver-pair-error']]) {
  test('five wrong codes in ' + where + ': the TV shows a new one, the Mac says so, and it pairs the TV', async (t) => {
    await home(t, async (h) => {
      const set = await h.plug();
      if (field === 'receiver-code') await h.openCastMenu();
      await h.type('0000', 4, field);
      assert.equal(h.says(error), NO_MATCH); assert.equal(set.code(), '1001', 'four: the same code');
      set.page.tick(60000); assert.equal(set.page.el('paircount').textContent, 'Code expires in 4:00');
      await h.type('0000', 1, field);
      await set.shows('a new code on the TV', '1002');
      assert.equal(set.says(), 'Enter this code in Spritz on your Mac');
      assert.equal(set.page.el('paircount').textContent, 'Code expires in 5:00', 'with its own five minutes');
      assert.equal(h.says(error), NEW_CODE);
      await h.type('1001', 1, field);
      assert.equal(h.says(error), NO_MATCH, 'the old one is not taken any more');
      await h.type('1002', 1, field);
      await until('the TV paired', set.paired);
    });
  });
}

test('someone guessing without end gets three codes; then only the TV brings another, and the Mac says so', async (t) => {
  await home(t, async (h) => {
    const set = await h.plug();
    await h.type('0000', 60);
    await set.shows('no code on the TV', null);
    assert.equal(set.says(), 'Pairing declined');
    assert.equal(set.heard.at(-1).reason, 'too many tries', 'TV apps before 0.6.1 show this too');
    assert.equal(h.says(), ASK_THERE);
    set.page.tick(600000);
    assert.equal(set.asked(), 1, 'the TV does not ask by itself');
    set.page.el('new-code').click();
    await set.shows('the code asked for', '1004'); // so 1001, 1002 and 1003 were all it had
    await h.type('1004');
    await until('the TV paired', set.paired);
  });
});

test('a code the TV fetches by itself when one runs out does not bring the new ones back', async (t) => {
  await home(t, async (h) => {
    const set = await h.plug();
    await h.type('0000', 10); await set.shows('the last new code', '1003');
    set.page.tick(301000); await set.shows('the code after five minutes', '1004');
    await h.type('0000', 5);
    await set.shows('no code on the TV', null);
  });
});

test('two TVs asking: only the one whose code is used up gets a new one, and both can be paired', async (t) => {
  await home(t, async (h) => {
    const first = await h.plug('Den'); await h.type('0000', 2);
    const second = await h.plug('Attic'); await h.type('0000', 3);
    await first.shows('a new code on the first TV', '1003');
    assert.equal(second.code(), '1002'); assert.equal(h.says(), NEW_CODE);
    assert.equal(h.asks(), 'Den', 'the form goes on naming the same TV');
    await h.type('1002'); await until('the second TV paired', second.paired);
    await h.type('1003'); await until('the first TV paired', first.paired);
  });
});

test('a used-up code matches nothing, not even an empty one', () => {
  const reg = R.emptyRegistry(), { code } = R.beginPairing(reg, { sessionId: 's1', receiverId: 'tv' });
  for (let i = 0; i < R.MAX_CODE_ATTEMPTS; i++) R.confirmPairing(reg, { code: 'x' });
  for (const typed of [code, '', null, undefined, 'null']) assert.equal(R.confirmPairing(reg, { code: typed }).ok, false, 'typed ' + typed);
});
