'use strict';
// Debug overlay (mockup next/tv-next.html `debug`). Hidden unless asked for: pressing 0 five times within 3 s on the
// remote shows a panel top-left with what the TV knows about the film; five more hide it. Never focusable, and
// a 0 typed into the address field is not counted. For testing on the TV without a laptop beside it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const D = require('../webos-receiver/debug-overlay');

test('five presses of 0 within 3 s toggle; slower presses start again', () => {
  let s = D.initial();
  for (let i = 0; i < 4; i++) { s = D.tap(s, 1000 + i * 200); assert.equal(s.toggle, false); }
  s = D.tap(s, 1800); assert.equal(s.toggle, true, 'fifth press toggles');
  s = D.tap(s, 1900); assert.equal(s.toggle, false, 'the count starts again after a toggle');
  let t = D.initial();
  for (const at of [0, 500, 1000, 1500]) t = D.tap(t, at);
  t = D.tap(t, 3600); assert.equal(t.toggle, false, 'the first press is too old by now');
});

test('rows from what the TV knows', () => {
  const rows = D.rows({
    version: '0.6.2', macName: 'Kenny’s MacBook Pro', macHost: '192.168.1.3:58211',
    url: 'http://192.168.1.3:58211/hls/abc/index.m3u8', videoWidth: 1920, videoHeight: 1080, picture: null,
    currentTime: 963.4, bufferedEnd: 1005.4, dropped: 18, total: 23104,
    download: { rate: 2100000, sources: 9 }, filmPos: 963.4
  });
  const get = (k) => rows.find((r) => r[0] === k);
  assert.deepEqual(rows[0], ['Spritz Receiver', '0.6.2', '']);
  assert.equal(get('Mac')[1], 'Kenny’s MacBook Pro · 192.168.1.3:58211');
  assert.equal(get('Stream')[1], 'HLS');
  assert.equal(get('Video')[1], '1920×1080 · SDR');
  assert.deepEqual(get('Buffer ahead'), ['Buffer ahead', '42 s', 'ok']);
  assert.deepEqual(get('Dropped frames'), ['Dropped frames', '18 of 23 104', 'w']);
  assert.equal(get('Download')[1], '2.1 MB/s · 9 sources');
  assert.equal(get('Position')[1], '963.4 s');
});

test('missing facts are shown as missing, not invented', () => {
  const rows = D.rows({ version: null, url: 'http://x/film.mp4', videoWidth: 0, videoHeight: 0, currentTime: 10, bufferedEnd: 11, dropped: null });
  const get = (k) => rows.find((r) => r[0] === k);
  assert.equal(rows[0][1], 'unknown');
  assert.equal(get('Mac')[1], '—');
  assert.equal(get('Stream')[1], 'file');
  assert.equal(get('Video')[1], '—');
  assert.deepEqual(get('Buffer ahead'), ['Buffer ahead', '1 s', 'w']);
  assert.equal(get('Dropped frames')[1], '—');
  assert.equal(get('Download'), undefined, 'no torrent, no row');
  assert.equal(get('Picture'), undefined);
  assert.equal(D.rows({ picture: 'hdr10', videoWidth: 3840, videoHeight: 1606 }).find((r) => r[0] === 'Video')[1], '3840×1606 · HDR10');
});

const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
test('the TV wires it: a script, a never-focusable panel, 0 not counted in the address field', () => {
  assert.match(html, /<script src="debug-overlay\.js"><\/script>/);
  assert.match(html, /<div id="dbg" hidden aria-hidden="true"><\/div>/);
  const keys = html.slice(html.indexOf("document.addEventListener('keydown'"), html.indexOf("document.addEventListener('keydown'") + 600);
  assert.match(keys, /if \(\(k === 48 \|\| k === 96\) && !typingInField\(\)\) debugTap\(\);/);
  assert.doesNotMatch(html, /id="dbg"[^>]*tabindex/);
});
