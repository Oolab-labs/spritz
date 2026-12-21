'use strict';
// Channels and codec on the audio list (mockup next-ui `tracks-next`, "5.1 · E-AC-3" on the right). The Mac knew both
// from its probe but sent the TV only id, title and language, so two English tracks looked the same.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { selectSourceAudio } = require('../src/main/receiver-audio-plan');
const proto = require('../src/main/receiver-protocol');
const M = require('../webos-receiver/track-menu');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

test('the Mac sends channels and codec with each audio track', () => {
  const info = { audio: [{ idx: 0, lang: 'eng', name: '', codec: 'eac3', channels: 6 }, { idx: 1, lang: 'jpn', name: '', codec: 'aac', channels: 2 }, { idx: 2, lang: 'und', name: '', codec: '', channels: 0 }] };
  const plan = selectSourceAudio(info, null, 0);
  assert.deepEqual(plan.catalog.map(t => [t.channels, t.codec]), [[6, 'eac3'], [2, 'aac'], [undefined, undefined]]);
});

test('the protocol accepts them, and only sane values', () => {
  const base = { type: 'load', mediaId: 'm', url: 'http://192.168.1.2:1/x', title: 't' };
  const parse = (t) => proto.parse(JSON.stringify({ v: 1, ...base, audioCatalog: [{ id: 'source-audio-0', title: '', lang: 'en', selected: true, ...t }] }));
  assert.equal(parse({ channels: 6, codec: 'eac3' }).ok, true);
  assert.equal(parse({}).ok, true, 'older Macs send neither');
  assert.equal(parse({ channels: 99 }).ok, false);
  assert.equal(parse({ channels: 2.5 }).ok, false);
  assert.equal(parse({ codec: 'e-ac-3!' }).ok, false);
  assert.equal(parse({ codec: 'x'.repeat(17) }).ok, false);
});

// The minimal picker (2026-12-21) shows audio rows as names only; audioFormat() stays for the Mac's data and
// any later "details" view, but the TV no longer prints it.
test('audioFormat reads them, and the TV panel does not print them', () => {
  assert.equal(M.audioFormat({ channels: 6, codec: 'eac3' }), '5.1 · E-AC-3');
  assert.equal(M.audioFormat({ channels: 2, codec: 'aac' }), '2.0 · AAC');
  assert.equal(M.audioFormat({ channels: 1, codec: 'ac3' }), 'Mono · AC-3');
  assert.equal(M.audioFormat({ channels: 8, codec: 'truehd' }), '7.1 · TrueHD');
  assert.equal(M.audioFormat({ channels: 3, codec: 'vorbis' }), '3 ch · VORBIS');
  assert.equal(M.audioFormat({ codec: 'dts' }), 'DTS');
  assert.equal(M.audioFormat({}), '');
  const f = html.slice(html.indexOf('function paintTrackColumn('), html.indexOf('function paintTrackMenu('));
  assert.doesNotMatch(f, /audioFormat|track-fmt/);
});
