'use strict';
// Review 2026-12-15 (bug 9): torrent download news named no film, so a report in flight when a torrent was replaced by
// a local file could show "Downloading at … from N sources" on that file. It now carries the mediaId it is about.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const proto = require('../src/main/receiver-protocol');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const fn = (src, name) => { const i = src.indexOf('function ' + name + '('); assert.ok(i >= 0, name); return src.slice(i, src.indexOf('\n}\n', i) + 3); };

test('the message carries the film it is about, and a bad one is refused', () => {
  const m = proto.parse(proto.serialize(proto.download('sid', { rate: 300000, sources: 4, mediaId: 'm7' })));
  assert.equal(m.ok, true);
  assert.equal(m.msg.mediaId, 'm7');
  assert.equal(proto.parse(proto.serialize(proto.download('sid', { rate: 1, sources: 1 }))).ok, true, 'an older Mac still parses');
  assert.equal(proto.parse(JSON.stringify(Object.assign(JSON.parse(proto.serialize(proto.download('sid', { rate: 1, sources: 1 }))), { mediaId: 7 }))).ok, false);
});

test('the Mac sends the TV’s current film with the news', () => {
  const src = read('src/renderer/renderer.js');
  const sent = [];
  const ctx = { engine: 'receiver', activeReceiver: { id: 'lg-1', mediaId: 'm7' }, lastDownloadSentAt: 0,
    soda: { receiver: { command: (id, what, arg) => { sent.push([id, what, arg]); return Promise.resolve(); } } } };
  vm.createContext(ctx);
  vm.runInContext(fn(src, 'forwardDownload'), ctx);
  ctx.forwardDownload({ speed: 300000, senders: 4 }, 5000);
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [['lg-1', 'download', { rate: 300000, sources: 4, mediaId: 'm7' }]]);
});

test('the TV ignores news about another film, and takes news that names none (an older Mac)', () => {
  const html = read('webos-receiver/index.html');
  const ctx = { media: { id: 'local-file' }, downloadNews: null, downloadFor: null, downloadZeroSince: null,
    SpritzWaiting: require('../webos-receiver/waiting'), Date };
  vm.createContext(ctx);
  vm.runInContext(fn(html, 'noteDownload'), ctx);
  ctx.noteDownload({ rate: 300000, sources: 4, mediaId: 'old-torrent' });
  assert.equal(ctx.downloadNews, null, 'the late torrent report does not land on the local file');
  ctx.noteDownload({ rate: 300000, sources: 4, mediaId: 'local-file' });
  assert.equal(ctx.downloadNews.rate, 300000);
  ctx.downloadNews = null;
  ctx.noteDownload({ rate: 1000, sources: 2 });
  assert.equal(ctx.downloadNews.rate, 1000);
});
