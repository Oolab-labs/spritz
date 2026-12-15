'use strict';
// Subtitle timing shared between the Mac and the TV (follow-up to #213). The Mac remembers a subtitle delay per show
// folder (history prefs, local files only). The TV now starts a film with that delay, and a timing the viewer keeps on
// the TV is saved back to the same place, so the Mac and the next episode use it too.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const proto = require('../src/main/receiver-protocol');
const D = require('../src/main/receiver-sub-delay');
const trust = require('../webos-receiver/receiver-trust');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

test('the load carries a remembered delay, and only a sane one', () => {
  const load = (d) => proto.parse(proto.serialize(proto.load('sid', { mediaId: 'm', url: 'http://x/a.m3u8', title: 't', subDelay: d })));
  assert.equal(load(0.4).ok, true);
  assert.equal(load(0.4).msg.subDelay, 0.4);
  assert.equal(load(0).msg.subDelay, undefined, 'no delay, no field');
  assert.equal(load(31).ok, false);
  assert.equal(load('0.4').ok, false);
  assert.equal(D.forLoad({ subDelay: -1.2 }), -1.2);
  assert.equal(D.forLoad({ subDelay: 0 }), undefined);
  assert.equal(D.forLoad({ subDelay: 99 }), undefined);
  assert.equal(D.forLoad(null), undefined);
  assert.equal(D.forLoad({ audioDelay: 1 }), undefined);
});

test('the TV reports a kept timing: authenticated, for the film it is playing, within limits', () => {
  assert.equal(proto.PRE_AUTH_ALLOWED.includes('subdelay'), false);
  const ok = (f) => proto.parse(proto.serialize(proto.subdelay('sid', f))).ok;
  assert.equal(ok({ mediaId: 'm', sec: 0.3 }), true);
  assert.equal(ok({ mediaId: 'm', sec: 0 }), true);
  assert.equal(ok({ mediaId: 'm', sec: 31 }), false);
  assert.equal(ok({ mediaId: 'm', sec: 'x' }), false);
  assert.equal(ok({ sec: 0.3 }), false);
  assert.equal(trust.mayReport('subdelay', false), false);
});

test('the Mac saves it only for the film it sent that TV, a local file, under the show folder', () => {
  const plan = { receiverId: 'r1', mediaId: 'm1', src: '/Media/Show/S01E03.mkv' };
  const local = (p) => (p.startsWith('/Media/') ? p : null);
  assert.deepEqual(D.toSave(plan, { receiverId: 'r1', mediaId: 'm1', sec: 0.34 }, local), { key: '/Media/Show', pref: { subDelay: 0.3 } });
  assert.equal(D.toSave(plan, { receiverId: 'r2', mediaId: 'm1', sec: 0.3 }, local), null, 'another TV');
  assert.equal(D.toSave(plan, { receiverId: 'r1', mediaId: 'old', sec: 0.3 }, local), null, 'an earlier film');
  assert.equal(D.toSave({ ...plan, src: 'magnet:?xt=urn:btih:abc' }, { receiverId: 'r1', mediaId: 'm1', sec: 0.3 }, local), null, 'not a local file');
  assert.equal(D.toSave(null, { receiverId: 'r1', mediaId: 'm1', sec: 0.3 }, local), null);
});

test('the wiring: TV starts with the delay and reports a kept change; the Mac sends and saves', () => {
  const html = read('webos-receiver/index.html');
  assert.match(html, /media\.subDelay = typeof m\.subDelay === 'number' \? m\.subDelay : 0;/);
  assert.match(html, /function closeTiming\(keep\) \{[\s\S]{0,400}if \(keep && \(media\.subDelay \|\| 0\) !== timingStart\) send\('subdelay', \{ mediaId: media\.id, sec: media\.subDelay \|\| 0 \}\);/);
  assert.match(read('src/main/receiver-service.js'), /h\.on\('subdelay'/);
  const main = read('src/main/main.js');
  assert.match(main, /subDelay: subDelayFor\(src\)/);
  assert.match(main, /receivers\.on\('subdelay', \(e\) => \{/);
  assert.match(main, /subDelayStore\.toSave\(receiverPlan, e, localMediaPath\)/);
});
