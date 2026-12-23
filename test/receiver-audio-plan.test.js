'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { selectSourceAudio } = require('../src/main/receiver-audio-plan');
const source = { vcodec: 'hevc', width: 3840, height: 2160, audio: [
  { idx: 0, name: 'English commentary', lang: 'eng', codec: 'aac', channels: 2 },
  { idx: 1, name: 'English original', lang: 'eng', codec: 'dts', channels: 6 }
] };
test('selected source codec and channels drive planning without losing source choices', () => {
  const plan = selectSourceAudio(source, 1);
  assert.equal(plan.index, 1);
  assert.deepEqual(plan.info.audio, [source.audio[1]]);
  assert.equal(plan.info.height, 2160);
  assert.deepEqual(plan.catalog.map(t => [t.id, t.selected]), [['source-audio-0', false], ['source-audio-1', true]]);
  assert.equal(plan.catalog[1].title, 'English original');
  assert.equal(source.audio.length, 2);
});
test('source ordinal is not its array position or native track index', () => {
  const plan = selectSourceAudio({ audio: [{ idx: 3, codec: 'aac' }] }, 3);
  assert.equal(plan.index, 3);
  assert.equal(plan.catalog[0].id, 'source-audio-3');
  assert.throws(() => selectSourceAudio({ audio: [{ idx: 3 }] }, 0), /unavailable/);
});
test('explicit selection requires a verified inventory and valid source ordinal', () => {
  for (const index of [-1, 32, 1.5, '1', NaN]) assert.throws(() => selectSourceAudio(source, index), /Invalid/);
  assert.throws(() => selectSourceAudio(null, 1), /inventory unavailable/);
  assert.throws(() => selectSourceAudio(source, 2), /unavailable/);
  assert.equal(selectSourceAudio(null).index, 0);
});

// The first cast must start on the language the Mac is playing. mpv's aid is 1-based per type and
// FFmpeg's 0:a:N is 0-based, so the ordinal is aid - 1.
test('audioOrdinalFromAid maps mpv aid to a source audio ordinal, or null when there is no explicit track', () => {
  const { audioOrdinalFromAid } = require('../src/main/receiver-audio-plan');
  assert.strictEqual(audioOrdinalFromAid('2'), 1);
  assert.strictEqual(audioOrdinalFromAid(1), 0);
  for (const v of ['auto', 'no', '', null, undefined, '0', '-1', '1.5', 'x']) assert.strictEqual(audioOrdinalFromAid(v), null, String(v));
});

test('a first-cast hint selects that track when the source has it', () => {
  const { selectSourceAudio } = require('../src/main/receiver-audio-plan');
  const info = { audio: [{ idx: 0, lang: 'eng' }, { idx: 1, lang: 'fra' }] };
  const r = selectSourceAudio(info, null, 1);
  assert.strictEqual(r.index, 1);
  assert.ok(r.catalog.find(t => t.id === 'source-audio-1').selected);
});

test('a hint the source lacks (external audio, stale id) falls back to track 0 instead of failing the cast', () => {
  const { selectSourceAudio } = require('../src/main/receiver-audio-plan');
  assert.strictEqual(selectSourceAudio({ audio: [{ idx: 0 }, { idx: 1 }] }, null, 7).index, 0);
  assert.strictEqual(selectSourceAudio({ audio: [] }, null, 1).index, 0);
});

test('an explicit request is still strict and wins over the hint', () => {
  const { selectSourceAudio } = require('../src/main/receiver-audio-plan');
  const info = { audio: [{ idx: 0 }, { idx: 1 }] };
  assert.strictEqual(selectSourceAudio(info, 0, 1).index, 0);
  assert.throws(() => selectSourceAudio(info, 5, 1), /unavailable/);
});

// The show's saved audio language (2026-12-23): the Mac's player opens every file on its first track, so the hint
// alone sent each next episode to the TV in that one.
test('the saved language picks its first track, over a hinted track in another language', () => {
  const { selectSourceAudio } = require('../src/main/receiver-audio-plan');
  const info = { audio: [{ idx: 0, lang: 'eng' }, { idx: 1, lang: 'FRE' }, { idx: 2, lang: 'fre' }, { idx: 3 }] };
  assert.strictEqual(selectSourceAudio(info, null, null, 'fre').index, 1);
  assert.strictEqual(selectSourceAudio(info, null, 0, 'fre').index, 1);
  assert.strictEqual(selectSourceAudio(info, null, 3, 'Fre').index, 1);
  assert.ok(selectSourceAudio(info, null, 0, 'fre').catalog[1].selected);
});
test('a hinted track already in the saved language stays: the one the Mac plays', () => {
  const { selectSourceAudio } = require('../src/main/receiver-audio-plan');
  const info = { audio: [{ idx: 0, lang: 'eng' }, { idx: 1, lang: 'fre' }, { idx: 2, lang: 'fre' }] };
  assert.strictEqual(selectSourceAudio(info, null, 2, 'fre').index, 2);
});
test('a language the source does not have, or none, changes nothing; an explicit request still wins', () => {
  const { selectSourceAudio } = require('../src/main/receiver-audio-plan');
  const info = { audio: [{ idx: 0, lang: 'eng' }, { idx: 1, lang: 'und' }, { idx: 2 }] };
  assert.strictEqual(selectSourceAudio(info, null, 1, 'fre').index, 1);
  assert.strictEqual(selectSourceAudio(info, null, null, 'fre').index, 0);
  for (const none of [undefined, null, '', 'und', 7]) assert.strictEqual(selectSourceAudio(info, null, 2, none).index, 2, String(none));
  assert.strictEqual(selectSourceAudio({ audio: [{ idx: 0, lang: 'eng' }, { idx: 1, lang: 'fre' }] }, 0, null, 'fre').index, 0);
  assert.strictEqual(selectSourceAudio({ audio: [] }, null, null, 'fre').index, 0);
});
// mpv and the server's probe can name one language differently: measured 2026-12-23 on an MKV with an IETF language
// element, mpv 'fr' and ffprobe 'fre'. A language saved from the Mac's menu must still find its track here.
test('fr, fre and fra are one language; so are en and eng, de, ger and deu', () => {
  const { selectSourceAudio } = require('../src/main/receiver-audio-plan');
  const info = { audio: [{ idx: 0, lang: 'eng' }, { idx: 1, lang: 'fre' }, { idx: 2, lang: 'ger' }] };
  for (const [saved, want] of [['fr', 1], ['fra', 1], ['FR', 1], ['fr-CA', 1], ['de', 2], ['deu', 2], ['en', 0], ['it', 0], ['zz-not a code', 0]]) assert.strictEqual(selectSourceAudio(info, null, null, saved).index, want, saved);
  assert.strictEqual(selectSourceAudio(info, null, 1, 'fr').index, 1, 'the hinted track is in the saved language already');
});
