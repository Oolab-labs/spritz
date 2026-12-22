'use strict';
// A TV that was just paired behaves like one that has reconnected. What a TV must know about this Mac (it answers
// requests, its name) came only with auth.ok, the reply to a TV that signs in again, and only then did the Mac note the
// TV's version and offer its last film. So right after pairing the TV took this Mac for an old one: no "Opening on your
// Mac…", no Cancel, no name, until it happened to reconnect.
// The whole TV page and the real receiver service run here, joined by a real socket.
const { version: VERSION } = require('../webos-receiver/appinfo.json'); // the TV app this Mac ships with
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { tv } = require('./helpers/tv-page');
const proto = require('../src/main/receiver-protocol');
const createReceiverService = require('../src/main/receiver-service');

const OFFER = { title: 'Show · S01E02', positionSec: 300, durationSec: 1500, at: 9e5 };
const until = async (what, fn) => {
  for (let i = 0; i < 300; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 10)); }
  throw new Error('timed out waiting for ' + what);
};

// `older`: what an older Mac leaves out of its messages.
async function home(fn, { older = [], macName = () => 'Office Mac' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-paired-'));
  const server = http.createServer((req, res) => res.end());
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const t = tv(), asked = [], url = 'ws://127.0.0.1:' + server.address().port + '/receiver';
  let offer = OFFER, heard = 0, ws = null;
  const mac = createReceiverService({ storePath: path.join(dir, 'r.json'), beaconPort: 0, lan: { onServer(f) { f(server); return () => {}; } },
    macName, lastWatched: () => offer });
  for (const type of ['carryon', 'cancel']) mac.on(type, (e) => asked.push([type, e.req]));
  mac.start();
  t.run('RECEIVER_VERSION = ' + JSON.stringify(VERSION));
  const hangUp = () => { if (ws) { ws.onmessage = null; ws.close(); } };
  // One connection: what the Mac says goes to the page, what the page says goes to the Mac.
  const dial = () => {
    t.run('authed = false; setConn(false, null)');
    const sock = ws = new WebSocket(url);
    let sid = null;
    t.sent.push = (m) => { sock.send(proto.serialize(proto.envelope(m[0], sid, m[1]))); return Array.prototype.push.call(t.sent, m); };
    sock.onmessage = (e) => {
      const m = JSON.parse(e.data); if (m.type === 'hello') sid = m.sid; for (const k of older) delete m[k];
      t.msg(m); if (m.type === 'lastwatched') heard++;
    };
  };
  const h = {
    t, mac, url, asked,
    // Pairing as a person does it: the code is read off the TV and typed on the Mac.
    async pair() {
      dial();
      await until('a code on the TV', () => /^\d{4}$/.test(t.el('code').textContent));
      assert.equal(mac.confirmPairing(t.el('code').textContent).ok, true);
      await until('the TV paired', () => t.run('authed'));
    },
    async leave() { hangUp(); await until('the TV gone', () => mac.targets().every((x) => x.status === 'offline')); },
    async back() { await h.leave(); dial(); await until('the TV signed in', () => t.run('authed')); },
    // The Mac offers its last film, as it does when one stops; everything it said before that has arrived too.
    async offered() { const n = heard; assert.equal(await mac.announceLast(mac.targets()[0].id), true); await until('the offer', () => heard > n); },
    forgets() { offer = null; mac.revoke(mac.targets()[0].id); },
    card: () => t.el('carry').hidden ? null : t.el('carry-name').textContent,
    lead: () => t.el('carry-ic').hidden ? null : t.el('carry-k').textContent
  };
  try { await fn(h); } finally {
    hangUp(); mac.stop();
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('just paired: Resume says the Mac is opening it, and can be cancelled', async () => {
  await home(async (h) => {
    await h.pair(); await h.offered();
    h.t.el('carry-resume').click();
    assert.equal(h.lead(), 'Opening on your Mac…');
    h.t.tick(15100);
    assert.equal(h.t.el('carry-cancel').hidden, false, 'slow: Cancel is offered');
    h.t.el('carry-cancel').click();
    await until('the Mac hearing both', () => h.asked.length === 2);
    const req = h.asked[0][1]; assert.ok(Number.isInteger(req), 'the request is numbered');
    assert.deepEqual(h.asked, [['carryon', req], ['cancel', req]]);
  });
});

test('just paired: the TV says which Mac it is connected to, not the one it knew before', async () => {
  await home(async (h) => {
    h.t.run("rememberMacName('Old Mac')");
    await h.pair();
    assert.equal(h.t.el('conn').textContent, 'Office Mac');
  });
});

test('just paired: the Mac offers the last film and lists the TV with its version', async () => {
  await home(async (h) => {
    await h.pair();
    await until('the last film on the TV', () => h.card() === OFFER.title);
    assert.deepEqual([h.mac.targets()[0].version, h.mac.targets()[0].versionStatus], [VERSION, 'ok']);
  });
});

test('removed and paired again: the film offered before is gone, as the Mac has forgotten it', async () => {
  await home(async (h) => {
    await h.pair(); await h.offered(); assert.equal(h.card(), OFFER.title);
    h.forgets();
    await until('the TV told', () => /removed this TV/.test(h.t.el('hint').textContent));
    h.t.run('pairAgain()'); h.t.el('code').textContent = '';
    await h.leave(); await h.pair();
    await until('the old card gone', () => h.card() === null);
  });
});

test('the TV knows and shows the same after pairing as after reconnecting', async () => {
  await home(async (h) => {
    const seen = async () => {
      await h.offered();
      return Object.assign(JSON.parse(h.t.run('JSON.stringify({ macAnswers: macAnswers, mac: macNameText(), authed: authed, refusal: refusal, offer: lastOffer })')),
        { texts: ['conn', 'eyebrow', 'hint', 'lede', 'carry-name', 'carry-when'].map((id) => h.t.el(id).textContent), card: h.card(), listed: { ...h.mac.targets()[0], lastSeen: null } });
    };
    await h.pair(); const paired = await seen();
    await h.back(); const back = await seen();
    assert.deepEqual(paired, back);
    assert.equal(back.macAnswers, true);
  });
});

test('paired with an older Mac: the TV keeps its own timers, whatever Mac it knew before', async () => {
  await home(async (h) => {
    h.t.run('macAnswers = true'); // the Mac before this one answered
    await h.pair(); await h.offered();
    h.t.el('carry-resume').click();
    assert.equal(h.t.el('carry-cancel').hidden, true, 'it cannot be cancelled there');
    assert.equal(h.t.el('carry-resume').textContent, 'Starting…');
    assert.equal(h.t.el('conn').textContent, 'Connected');
    h.t.tick(60100);
    assert.match(h.t.el('carry-k').textContent, /didn.t start it/);
  }, { older: ['answers', 'macName'] });
});

test('a TV that asks to pair without having greeted is paired all the same', async () => {
  await home(async (h) => {
    const sock = new WebSocket(h.url), said = {};
    sock.onmessage = (e) => { const m = JSON.parse(e.data); said[m.type] = m; if (m.type === 'hello') sock.send(proto.serialize(proto.envelope('pair.request', m.sid, { receiverId: 'tv' }))); };
    await until('a code', () => said['pair.challenge']);
    assert.deepEqual(h.mac.confirmPairing(said['pair.challenge'].code), { ok: true, receiverId: 'tv' });
    await until('the pairing', () => said['pair.accepted']);
    assert.equal(h.mac.targets()[0].status, 'online');
    sock.close();
  });
});

test('a Mac that cannot tell its name pairs the TV too, and the TV shows no name', async () => {
  for (const macName of [null, () => null, () => { throw new Error('no name'); }]) {
    await home(async (h) => { await h.pair(); assert.equal(h.t.el('conn').textContent, 'Connected'); }, { macName });
  }
});
