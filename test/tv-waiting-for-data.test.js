'use strict';
// Waiting for data (mockup next/tv-next.html `waitdata`, `waitstuck`; known problem in rc.20: "a stalled torrent
// shows no message"). When a torrent playing on the Spritz TV app runs out of film, the TV showed a spinner and
// "Loading {title}" and nothing about why. The Mac now forwards the download rate and sources every 2 s while a
// torrent plays on the TV, and the TV shows a card top-right instead of the spinner, saying so; after a minute
// with nothing arriving it says that instead.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const proto = require('../src/main/receiver-protocol');
const W = require('../webos-receiver/waiting');
const { tv, film, said } = require('./helpers/tv-page');

test('the Mac can send download progress; it parses, and a bad one does not', () => {
  const m = proto.download('sid', { rate: 312000, sources: 4 });
  assert.equal(m.type, 'download');
  assert.ok(proto.parse(JSON.stringify(m)).ok);
  assert.ok(proto.POST_AUTH_ONLY.includes('download'), 'never sent to a TV that has not proved itself');
  const bad = (f) => proto.parse(JSON.stringify(Object.assign(proto.envelope('download', 'sid', {}), f))).ok;
  assert.equal(bad({ rate: -1, sources: 1 }), false);
  assert.equal(bad({ rate: 'fast', sources: 1 }), false);
  assert.equal(bad({ rate: 1, sources: 1.5 }), false);
});

test('the TV accepts it only from a proven Mac', () => {
  const T = require('../webos-receiver/receiver-trust');
  assert.equal(T.accepts('download', { authed: true, pairRequested: false }), true);
  assert.equal(T.accepts('download', { authed: false, pairRequested: false }), false);
});

test('no download news (a local file, or an older Mac): nothing changes', () => {
  assert.equal(W.view({ loading: true, playedOnce: true, download: null, now: 10000 }), null);
});

test('mid-film, out of data, with fresh download news: the waiting card with rate and sources', () => {
  const v = W.view({ loading: true, playedOnce: true, download: { rate: 312000, sources: 4, at: 9000 }, zeroSince: null, now: 10000 });
  assert.equal(v.kind, 'waiting');
  assert.equal(v.t1, 'Waiting for more of the film');
  assert.equal(v.t2, 'Downloading at 0.3 MB/s from 4 sources');
  const one = W.view({ loading: true, playedOnce: true, download: { rate: 2100000, sources: 1, at: 9000 }, now: 10000 });
  assert.equal(one.t2, 'Downloading at 2.1 MB/s from 1 source');
});

test('the card is for running out mid-film only: not while starting, not when playing', () => {
  const d = { rate: 1, sources: 1, at: 9000 };
  assert.equal(W.view({ loading: true, playedOnce: false, download: d, now: 10000 }), null, 'the start screen is its own design');
  assert.equal(W.view({ loading: false, playedOnce: true, download: d, now: 10000 }), null);
});

test('news older than 10 s is not shown: the Mac may have gone', () => {
  assert.equal(W.view({ loading: true, playedOnce: true, download: { rate: 1, sources: 1, at: 0 }, now: 10001 }), null);
});

test('after a minute with nothing arriving it says so', () => {
  const d = { rate: 0, sources: 0, at: 99000 };
  const early = W.view({ loading: true, playedOnce: true, download: d, zeroSince: 50000, now: 100000 });
  assert.equal(early.kind, 'waiting');
  assert.equal(early.t2, 'Nothing is arriving right now');
  const v = W.view({ loading: true, playedOnce: true, download: d, zeroSince: 40000, now: 100000 });
  assert.equal(v.kind, 'stuck');
  assert.equal(v.t1, 'Nothing has arrived for a minute');
  assert.equal(v.t2, 'No one is sharing this part right now'); // it now asks: tv-wait-buttons.test.js
});

test('zeroSince starts at the first empty report and clears when data flows', () => {
  assert.equal(W.zeroSince(null, { rate: 0 }, 5000), 5000);
  assert.equal(W.zeroSince(5000, { rate: 0 }, 9000), 5000);
  assert.equal(W.zeroSince(5000, { rate: 200000, sources: 3 }, 9000), null);
});

// Seen on the LG (rc.21 checklist, 2026-12-21): the film stalled and the card stayed on "Waiting for more of the film"
// for over two minutes, flipping between "Nothing is arriving right now" and "Downloading at 0.0 MB/s from 0 sources".
// The Mac forwards the torrent's average speed, which tails off for a while after the last peer goes, so a report of a
// few bytes a second kept restarting the minute and Keep waiting / Stop never came. Under 50 KB/s (what the card
// itself rounds to 0.0 MB/s), or from no source, nothing is arriving.
test('a trickle from no one is nothing arriving: the minute runs out and the card asks', () => {
  let since = null, v = null;
  for (let t = 0; t <= 70000; t += 2000) {
    const d = { rate: t % 4000 ? 2600 : 0, sources: 0, at: t };
    since = W.zeroSince(since, d, t);
    v = W.view({ loading: true, playedOnce: true, download: d, zeroSince: since, now: t });
  }
  assert.equal(v.kind, 'stuck', 'after 70 s of trickle the card must ask');
  const tiny = W.view({ loading: true, playedOnce: true, download: { rate: 30000, sources: 2, at: 9000 }, zeroSince: 9000, now: 10000 });
  assert.equal(tiny.t2, 'Nothing is arriving right now', 'no "Downloading at 0.0 MB/s"');
  assert.equal(W.zeroSince(5000, { rate: 900000, sources: 0 }, 9000), 5000, 'no source sending: nothing is arriving');
});

const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
test('the TV loads the helper, keeps the news per film, and shows the card in place of the spinner', () => {
  assert.match(html, /<script src="waiting\.js"><\/script>/);
  assert.match(html, /if \(m\.type === 'download'\) return void noteDownload\(m\);/);
  const t = tv(); film(t); t.v.readyState = 2; t.tick(3000);
  assert.deepEqual([said(t), t.el('loading').hidden], [null, false], 'no news yet: the spinner');
  t.msg({ type: 'download', mediaId: 'm1', rate: 312000, sources: 4 }); t.tick(300);
  assert.deepEqual([said(t), t.el('loading').hidden], [['Waiting for more of the film', 'Downloading at 0.3 MB/s from 4 sources'], true], 'the message replaces the spinner');
  film(t, 'm2'); t.v.readyState = 2; t.tick(3000);
  assert.deepEqual([said(t), t.el('loading').hidden], [null, false], 'the last film’s news is not this one’s');
});

const renderer = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
function body(src, name) {
  const start = src.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name + ' exists');
  let depth = 0, i = src.indexOf('{', start);
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) break; }
  return src.slice(start, i + 1);
}

test('the Mac forwards torrent progress to the TV playing it, at most every 2 s', () => {
  const sent = [];
  const ctx = { engine: 'receiver', activeReceiver: { id: 'lg-1' }, lastDownloadSentAt: 0,
    soda: { receiver: { command: (id, what, arg) => { sent.push([id, what, arg]); return Promise.resolve({ ok: true }); } } } };
  vm.createContext(ctx);
  vm.runInContext(body(renderer, 'forwardDownload') + '\nthis.f = forwardDownload;', ctx);
  ctx.f({ speed: 312000.7, senders: 4, peers: 9 }, 10000);
  ctx.f({ speed: 1, senders: 1 }, 11000);
  assert.equal(sent.length, 1);
  assert.equal(JSON.stringify(sent[0]), JSON.stringify(['lg-1', 'download', { rate: 312001, sources: 4 }]));
  ctx.f({ speed: 0, peers: 3 }, 12000);
  assert.equal(JSON.stringify(sent[1][2]), JSON.stringify({ rate: 0, sources: 3 }), 'peers stand in when senders is missing');
  ctx.engine = 'mpv';
  ctx.f({ speed: 5, senders: 1 }, 20000);
  assert.equal(sent.length, 2, 'not casting to the Spritz TV app: nothing sent');
  assert.match(renderer, /forwardDownload\(p, Date\.now\(\)\)/);
});

test('the service sends download to the TV', () => {
  const svc = fs.readFileSync(path.join(__dirname, '../src/main/receiver-service.js'), 'utf8');
  assert.match(svc, /what === 'download'\) return \{ ok: hub\.send\(sid, proto\.download\(sid, arg \|\| \{\}\)\) \}/);
});
