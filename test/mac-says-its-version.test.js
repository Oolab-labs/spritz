'use strict';

// Neither app could tell the other's version (assessment 2026-12-30, recommendation 2). The TV says its own in its
// greeting, but the Mac said nothing back: a TV cannot know that the Mac carries a newer TV app, and a bug report had
// only one of the two numbers. And the discovery reply, which a TV reads to catch a newer Mac before it connects, gave
// the protocol number as a bare 1 written a second time, not the protocol's own.
//
// Now, once a TV has proved itself, the Mac says which Spritz it is (`app`) and which TV app it was released with
// (`tvApp`). The discovery reply's protocol number is the protocol's. And the Mac's log has both versions on one line.
// What the TV does with them (the update screen) is the next change; a TV app of today ignores the two fields.
//
// The real receiver service on a real socket (helpers/receiver-mac.js).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const proto = require('../src/main/receiver-protocol');
const { RECOMMENDED_RECEIVER_VERSION } = require('../src/main/receiver-version');
const { withMac, until } = require('./helpers/receiver-mac');

const signedIn = (c) => c.msgs.find((m) => m.type === 'auth.ok');
const beacon = (port) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port, path: '/spritz/hello' }, (res) => {
    let body = ''; res.on('data', (d) => { body += d; }); res.on('end', () => resolve(JSON.parse(body)));
  }).on('error', reject);
});

test('a TV that has proved itself is told which Spritz this is, and which TV app it carries', async () => {
  await withMac(async ({ connect }) => {
    const ok = signedIn(await connect(null));
    assert.deepEqual([ok.app, ok.tvApp], ['2.0.0-rc.22', RECOMMENDED_RECEIVER_VERSION]);
  }, { appVersion: '2.0.0-rc.22' });
});

test('left to itself, the Mac says the version in its own package.json', async () => {
  await withMac(async ({ connect }) => {
    const ok = signedIn(await connect(null));
    assert.equal(ok.app, require('../package.json').version);
    assert.equal(ok.tvApp, RECOMMENDED_RECEIVER_VERSION);
  });
});

test('a Mac that does not know its own version says only the TV app it carries', async () => {
  await withMac(async ({ connect }) => {
    const ok = signedIn(await connect(null));
    assert.equal('app' in ok, false);
    assert.equal(ok.tvApp, RECOMMENDED_RECEIVER_VERSION);
  }, { appVersion: null });
});

test('the log has both versions on one line when a TV signs in', async () => {
  const lines = [];
  await withMac(async ({ connect }) => {
    await connect(null);
    await until('the line', () => lines.some((l) => /authenticated/.test(l)));
    const line = lines.find((l) => /authenticated/.test(l));
    assert.match(line, /TV app 0\.6\.2/, line);
    assert.match(line, /Spritz 2\.0\.0-rc\.22/, line);
    assert.match(line, new RegExp('carries TV app ' + RECOMMENDED_RECEIVER_VERSION.replace(/\./g, '\\.')), line);
  }, { appVersion: '2.0.0-rc.22', onLog: (l) => lines.push(l) });
});

test('the discovery reply gives the protocol\'s own number, not one written a second time', async () => {
  const was = proto.PROTOCOL_VERSION;
  try {
    await withMac(async ({ svc }) => {
      await until('the beacon', () => svc.beaconPort() > 0);
      assert.equal((await beacon(svc.beaconPort())).protocol, was);
      Object.assign(proto, { PROTOCOL_VERSION: was + 6 }); // the day the protocol's number is raised
      assert.equal((await beacon(svc.beaconPort())).protocol, was + 6);
    });
  } finally { Object.assign(proto, { PROTOCOL_VERSION: was }); }
});

test('a version that is not a short plain string is refused, in auth.ok and in pair.accepted', () => {
  const ok = (type, extra) => proto.parse(proto.serialize({ ...(type === 'auth.ok' ? proto.authOk('s', { receiverId: 'lg-1' }) : proto.pairAccepted('s', { receiverId: 'lg-1', token: 't' })), ...extra })).ok;
  for (const type of ['auth.ok', 'pair.accepted']) {
    for (const good of [{}, { app: '2.0.0-rc.22', tvApp: '0.8.0' }, { tvApp: '0.8.0' }]) assert.equal(ok(type, good), true, type + ' ' + JSON.stringify(good));
    for (const bad of [{ app: 2 }, { app: '' }, { tvApp: 'x'.repeat(40) }, { tvApp: null }, { app: '<b>1</b>' }]) assert.equal(ok(type, bad), false, type + ' ' + JSON.stringify(bad));
  }
});
