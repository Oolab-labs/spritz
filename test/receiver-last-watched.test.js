'use strict';
// "You stopped here" (mockup next/tv-next.html `carryon`), part 2: the Mac remembers the last film played on each
// TV and offers it to that TV. Only while the film can still be opened and there is a place to resume: the same
// rule Continue Watching uses (not in the first 30 s, not in the last 20 s, not a local file that is gone).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const proto = require('../src/main/receiver-protocol');
const L = require('../src/main/receiver-last');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rx-last-'));

test('remembers one film per TV, across restarts, and only sane entries', () => {
  const dir = tmp(), file = path.join(dir, 'receiver-last.json');
  const a = L.createStore(file);
  a.note('lg-1', '/films/F.mkv', 'Film', 1000);
  a.note('lg-1', '/films/G.mkv', 'Other', 2000);
  a.note('lg-2', 'magnet:?xt=urn:btih:abc#spritz-file=3', 'Show S01E03', 3000);
  a.note('', '/x', 'bad', 1); a.note('lg-3', '', 'bad', 1);
  a.flush();
  const b = L.createStore(file);
  assert.deepEqual(b.get('lg-1'), { key: '/films/G.mkv', title: 'Other', at: 2000 });
  assert.equal(b.get('lg-2').key, 'magnet:?xt=urn:btih:abc#spritz-file=3');
  assert.equal(b.get('lg-3'), null);
  b.forget('lg-1'); b.flush();
  assert.equal(L.createStore(file).get('lg-1'), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('keeps at most 32 TVs, dropping the oldest', () => {
  const dir = tmp(), s = L.createStore(path.join(dir, 'r.json'));
  for (let i = 0; i < 40; i++) s.note('tv-' + i, '/f' + i, 't', i);
  assert.equal(s.get('tv-0'), null);
  assert.equal(s.get('tv-39').key, '/f39');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('an unreadable store is kept aside, not overwritten', () => {
  const dir = tmp(), file = path.join(dir, 'r.json');
  fs.writeFileSync(file, '{not json');
  const s = L.createStore(file); s.note('lg-1', '/f', 't', 1); s.flush();
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('r.json.invalid-')));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('what is offered', () => {
  const e = { key: '/films/F.mkv', title: 'Film', at: 5 };
  assert.deepEqual(L.offer(e, { pos: 2530, dur: 3800 }, false), { title: 'Film', positionSec: 2530, durationSec: 3800, at: 5 });
  assert.equal(L.offer(null, { pos: 2530, dur: 3800 }, false), null);
  assert.equal(L.offer(e, null, false), null, 'no saved place');
  assert.equal(L.offer(e, { pos: 12, dur: 3800 }, false), null, 'barely started');
  assert.equal(L.offer(e, { pos: 3790, dur: 3800 }, false), null, 'finished');
  assert.equal(L.offer(e, { pos: 2530, dur: 3800 }, true), null, 'the file is gone');
  assert.equal(L.offer({ key: '/f', title: '', at: 5 }, { pos: 100, dur: 900, title: 'From history' }, false).title, 'From history');
});

test('the message: post-auth only, validated, and empty means "nothing to offer"', () => {
  assert.ok(proto.POST_AUTH_ONLY.includes('lastwatched'));
  const ok = (f) => proto.parse(proto.serialize(proto.lastwatched('sid', f))).ok;
  assert.equal(ok({ title: 'Film', positionSec: 2530, durationSec: 3800, at: 5 }), true);
  assert.equal(ok({}), true);
  assert.equal('title' in proto.lastwatched('sid', {}), false);
  assert.equal(ok({ title: 'x'.repeat(300), positionSec: 1, durationSec: 2, at: 5 }), false);
  assert.equal(ok({ title: 'Film', positionSec: 5, durationSec: 2, at: 5 }), false, 'position past the end');
});

test('the Mac wires it: the renderer notes the film it sends to a TV, main answers from history', () => {
  const r = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
  assert.match(r, /soda\.receiver\.noteLast\(target\.id, currentKey, currentTitle, tvNextEpisode\(\), tvPackFiles\(\)\)/);
  const pre = fs.readFileSync(path.join(__dirname, '../src/preload/preload.js'), 'utf8');
  assert.match(pre, /noteLast: \(receiverId, key, title, next, pack\) => ipcRenderer\.send\('receiver:note-last', \{ receiverId, key, title, next, pack \}\)/);
  const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  assert.match(main, /ipcMain\.on\('receiver:note-last'/);
  assert.match(main, /lastWatched: \(receiverId\) => tvOffers\.offer\(receiverId, continueOnTv\)/);
  assert.match(main, /receivers\.announceLast\(receiverId\)/);
});
