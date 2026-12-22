'use strict';
// Picture-format notice (mockup next/tv-next.html `hdr`, `sdr`; one box since 2026-12-22). For 3 s when a film starts,
// the TV says what picture it is getting: "HDR10, as recorded" when the Mac kept HDR, or "Shown in SDR, this film is
// HDR10" when the Mac converted it. A plain SDR film gets no notice. The Mac knows which it sent and says so
// in the load (`picture`); the TV has no reliable way to find out on its own.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const proto = require('../src/main/receiver-protocol');
const { tv, film, said } = require('./helpers/tv-page');
const P = require('../webos-receiver/picture-format');

test('load carries the picture the Mac sent; an unknown value is refused, none is fine', () => {
  const ok = (picture) => proto.parse(proto.serialize(proto.load('sid', { mediaId: 'm', url: 'http://x/y.m3u8', picture }))).ok;
  assert.equal(proto.load('sid', { mediaId: 'm', url: 'u', picture: 'hdr10' }).picture, 'hdr10');
  assert.equal(ok('hdr10'), true);
  assert.equal(ok('sdr-converted'), true);
  assert.equal('picture' in proto.load('sid', { mediaId: 'm', url: 'u' }), false);
  const bad = proto.envelope('load', 'sid', { mediaId: 'm', epoch: null, url: 'u', title: null, startSec: 0, autoplay: true, picture: 'dolby' });
  assert.equal(proto.parse(JSON.stringify(bad)).ok, false);
});

test('what the notice says', () => {
  assert.equal(P.view(undefined, 1080), null, 'plain SDR, or an older Mac: no notice');
  assert.deepEqual(P.view('hdr10', 1080), { t: 'HDR10', h: 'As recorded' });
  assert.deepEqual(P.view('hdr10', 2160), { t: 'HDR10', h: '4K · as recorded' });
  assert.deepEqual(P.view('hdr10', 1606), { t: 'HDR10', h: '4K · as recorded' }, 'a scope 4K film is 3840x1606');
  assert.deepEqual(P.view('sdr-converted', 1080), { t: 'Shown in SDR', h: 'This film is HDR10' });
  assert.equal(P.SHOW_MS, 3000);
});

test('the TV is 4K when the picture is wide, not only tall', () => {
  assert.equal(P.is4k(3840, 1606), true);
  assert.equal(P.is4k(1920, 1080), false);
});

const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
test('the TV keeps the picture per film and shows the notice on the film’s first start only', () => {
  assert.match(html, /<script src="picture-format\.js"><\/script>/);
  assert.match(html, /media\.picture = m\.picture \|\| null;/);
  const t = tv(), plays = () => t.v.L.playing.forEach((f) => f({}));
  t.msg({ type: 'load', mediaId: 'm1', url: 'http://x/a.m3u8', title: 'Film', startSec: 0, picture: 'hdr10' }); t.v.L.loadedmetadata.slice().forEach((f) => f({}));
  assert.equal(said(t), null); plays(); assert.deepEqual(said(t), ['HDR10', 'As recorded']);
  t.tick(2900); assert.ok(said(t)); t.tick(200); assert.equal(said(t), null);
  plays(); assert.equal(said(t), null, 'not again after a pause or a seek');
  film(t, 'm2'); assert.equal(said(t), null, 'the next film is plain SDR');
});

test('the Mac says which picture it sent the TV', () => {
  const lan = fs.readFileSync(path.join(__dirname, '../src/main/lanserver.js'), 'utf8');
  assert.match(lan, /function pictureSent\(/);
  const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  assert.match(main, /picture: metadata && metadata\.picture/);
  const svc = fs.readFileSync(path.join(__dirname, '../src/main/receiver-service.js'), 'utf8');
  assert.match(svc, /\.\.\.\(plan && typeof plan\.picture === 'string' \? \{ picture: plan\.picture \} : \{\}\)/);
});

test('pictureSent: HDR kept, HDR converted, or nothing to say', () => {
  const { pictureSent } = require('../src/main/lanserver');
  assert.equal(pictureSent({ hdr: 'preserve' }), 'hdr10');
  assert.equal(pictureSent({ hdr: 'tonemap' }), 'sdr-converted');
  assert.equal(pictureSent({ hdr: 'none' }), undefined);
  assert.equal(pictureSent(null), undefined);
});
