'use strict';
// The peers/speed pill fades out with the control bar (armIdle adds .controls-hidden). A progress
// tick arrives about once a second and used to remove that class, so the pill came back over a clean
// picture while the controls stayed hidden. A tick must keep the pill in step with the controls.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');

const classList = (...init) => { const s = new Set(init); return { add: (...c) => c.forEach((x) => s.add(x)), remove: (...c) => c.forEach((x) => s.delete(x)), contains: (c) => s.has(c) }; };

function harness(controlsIdle) {
  let onProgress;
  const torrentStatus = { classList: classList('controls-hidden'), replaceChildren() {}, title: '' };
  const ctx = { engine: 'mpv', torrentActive: true, forwardDownload() {}, paintBuffered() {}, torrentStatus, controls: { classList: controlsIdle ? classList('idle') : classList() },
    st: { loaded: true, paused: false }, prettyBytes: String,
    document: { createElement: () => ({ className: '' }), createTextNode: (t) => t },
    SpritzTorrentStatus: { model: () => ({ complete: false, dot: 'good', text: '2.1 MB/s · 17 peers' }) },
    soda: { torrent: { onProgress: (fn) => { onProgress = fn; } } } };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('soda.torrent.onProgress((p) => {'), source.indexOf('soda.torrent.onReady(')), ctx);
  onProgress({});
  return torrentStatus.classList;
}

test('a progress tick keeps the pill hidden while the controls are idle', () => {
  assert.equal(harness(true).contains('controls-hidden'), true);
});

test('a progress tick shows the pill while the controls are up', () => {
  assert.equal(harness(false).contains('controls-hidden'), false);
});
