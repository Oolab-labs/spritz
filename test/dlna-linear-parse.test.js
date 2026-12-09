'use strict';

// A DLNA device description is attacker-controlled XML (see dlna-hardening.test.js), and it was read
// with regexes that go quadratic on crafted input: `<friendlyName>` repeated with no closing tag made
// ONE lookup take 1.5 s at 400 KB and ~14 s at the 1 MB body cap — inside the Electron main process,
// so the whole app froze. The device stayed in the on-disk cache and was re-fetched on every
// discovery, so the freeze came back after a restart. (2026-12 security review, M2.)
//
// Two layers, each tested: descriptions are capped at 64 KB (real ones are a few KB), and the
// scanning itself is linear, so even a 1 MB SOAP reply cannot freeze anything.

const { test } = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fakeRenderer } = require('./fake-devices');
const X = require('../src/main/xml-scan');

// What the scanners were handed during discovery. dlna.js takes tag/blocks from this module when it is first
// required, so they are wrapped here, before any test requires it.
let largestScanned = 0;
for (const fn of ['tag', 'blocks']) {
  const real = X[fn];
  X[fn] = (xml, name) => { largestScanned = Math.max(largestScanned, String(xml).length); return real(xml, name); };
}

const CACHE = path.join(os.tmpdir(), 'spritz-test-cache-linear.json');
process.env.SPRITZ_DLNA_CACHE = CACHE;
let saved = null;
function seed(loc) {
  try { saved = fs.readFileSync(CACHE, 'utf8'); } catch (e) { saved = null; }
  fs.writeFileSync(CACHE, JSON.stringify([{ location: loc, host: new URL(loc).hostname, name: 'x' }]));
}
function restore() { try { if (saved === null) fs.unlinkSync(CACHE); else fs.writeFileSync(CACHE, saved); } catch (e) {} }

const AVT = 'urn:schemas-upnp-org:service:AVTransport:1';
const valid = (base, pad) => `<?xml version="1.0"?><root><URLBase>${base}</URLBase><device>`
  + `<friendlyName>Padded TV</friendlyName>${pad ? '<!--' + 'p'.repeat(pad) + '-->' : ''}<serviceList><service>`
  + `<serviceType>${AVT}</serviceType><controlURL>/ctrl</controlURL></service></serviceList></device></root>`;

// The longest the event loop went without running, while discovery fetched and parsed a description.
function discoverWatchingTheLoop(dlna, ms) {
  return new Promise((resolve) => {
    let last = Date.now(), worst = 0, list = [];
    const tick = setInterval(() => { const now = Date.now(); worst = Math.max(worst, now - last); last = now; }, 5);
    dlna.on('devices', (l) => { list = l; });
    dlna.startDiscovery();
    setTimeout(() => { clearInterval(tick); resolve({ worst, list }); }, ms);
  });
}

// ---- the behaviour, end to end ------------------------------------------------------------------

test('a hostile description cannot stall the main process', async (t) => {
  const r = await fakeRenderer({ description: () => AVT + '<friendlyName>'.repeat(Math.floor(400e3 / 14)) });
  if (!r.location) return t.skip('no LAN address on this machine');
  seed(r.location);
  const dlna = require('../src/main/dlna.js')();
  try {
    largestScanned = 0;
    const { worst, list } = await discoverWatchingTheLoop(dlna, 3000);
    // The judgement that does not depend on the machine: the 400 KB body never reaches a scanner.
    assert.ok(largestScanned <= 64 * 1024, 'a ' + largestScanned + '-character description was parsed');
    // A backstop against the freeze itself, sized to it (1.5 s for this body before the fix). A tighter
    // wall-clock limit failed on a busy CI runner at 365 ms with nothing being parsed at all (2026-12-08).
    assert.ok(worst < 1000, 'the event loop was blocked for ' + worst + ' ms during discovery');
    assert.ok(!list.find((d) => d.location === r.location), 'a non-description must not register');
  } finally { dlna.teardown(); r.srv.close(); restore(); }
});

test('a description over 64 KB is refused, one under it still registers', async (t) => {
  const big = await fakeRenderer({ description: (base) => valid(base, 70 * 1024) });
  if (!big.location) return t.skip('no LAN address on this machine');
  const small = await fakeRenderer({ description: (base) => valid(base, 30 * 1024) });
  try {
    seed(big.location);
    let dlna = require('../src/main/dlna.js')();
    try {
      const { list } = await discoverWatchingTheLoop(dlna, 1500);
      assert.ok(!list.find((d) => d.location === big.location), 'a 70 KB description was accepted');
    } finally { dlna.teardown(); restore(); }
    seed(small.location);
    dlna = require('../src/main/dlna.js')();
    try {
      const { list } = await discoverWatchingTheLoop(dlna, 1500);
      const found = list.find((d) => d.location === small.location);
      assert.ok(found, 'a 30 KB description must still register');
      assert.equal(found.name, 'Padded TV');
    } finally { dlna.teardown(); restore(); }
  } finally { big.srv.close(); small.srv.close(); }
});

// ---- the scanners: same answers as the regexes they replace, in linear time --------------------

const oldTag = (xml, name) => { const m = new RegExp('<' + name + '[^>]*>([\\s\\S]*?)</' + name + '>', 'i').exec(xml); return m ? m[1].trim() : null; };
const oldBlocks = (xml, name) => xml.match(new RegExp('<' + name + '>[\\s\\S]*?</' + name + '>', 'gi')) || [];

// Deterministic, so a failure reproduces.
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const PIECES = ['<friendlyName>', '</friendlyName>', '<friendlyName attr="x">', '<FRIENDLYNAME>', '</FriendlyName>',
  '<friendlyNameX>', '</friendlyNameX>', '<service>', '</service>', '<SERVICE>', '</Service>', '<serviceList>',
  'TV', ' ', '\n', '>', '<', '</', 'İ', 'ß', 'é'];

test('tag() gives the same answer as the regex it replaces, on 3000 generated documents', () => {
  const r = rng(7);
  for (let i = 0; i < 3000; i++) {
    let xml = '';
    const n = 1 + Math.floor(r() * 14);
    for (let k = 0; k < n; k++) xml += PIECES[Math.floor(r() * PIECES.length)];
    for (const name of ['friendlyName', 'service', 'URLBase']) {
      assert.strictEqual(X.tag(xml, name), oldTag(xml, name), JSON.stringify({ xml, name }));
    }
  }
});

test('blocks() gives the same answer as the regex it replaces, on 3000 generated documents', () => {
  const r = rng(11);
  for (let i = 0; i < 3000; i++) {
    let xml = '';
    const n = 1 + Math.floor(r() * 14);
    for (let k = 0; k < n; k++) xml += PIECES[Math.floor(r() * PIECES.length)];
    assert.deepStrictEqual(X.blocks(xml, 'service'), oldBlocks(xml, 'service'), JSON.stringify(xml));
  }
});

test('the real LG description and a SOAP fault parse as before', () => {
  const lg = '<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0"><device>'
    + '<friendlyName>[LG] webOS TV NANO80T6A</friendlyName><serviceList>'
    + '<service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>/upnp/control/RenderingControl1</controlURL></service>'
    + '<service><serviceType>' + AVT + '</serviceType><controlURL>/upnp/control/AVTransport1</controlURL></service>'
    + '</serviceList></device></root>';
  assert.equal(X.tag(lg, 'friendlyName'), '[LG] webOS TV NANO80T6A');
  assert.deepStrictEqual(X.blocks(lg, 'service'), oldBlocks(lg, 'service'));
  assert.equal(X.tag(X.blocks(lg, 'service')[1], 'controlURL'), '/upnp/control/AVTransport1');
  const fault = '<s:Fault><detail><UPnPError><errorCode>714</errorCode><errorDescription>Illegal MIME-type</errorDescription></UPnPError></detail></s:Fault>';
  assert.equal(X.tag(fault, 'errorCode'), '714');
});

// Linear by count, not by clock: the 50 ms wall-clock limit failed on CI's Intel runners (106 ms, 134 ms) while
// the scanner was linear (ci-cd-review-2026-12-09 #1). Every search the scanner makes is counted by how far it
// moves through the input; the total must stay within a few passes of the input, and every pattern must be a plain
// literal, so no single search can backtrack. A quadratic scanner fails the same check (last test below).
function scanCost(run, doc) {
  const exec = RegExp.prototype.exec, indexOf = String.prototype.indexOf;
  let chars = 0; const patterns = new Set();
  RegExp.prototype.exec = function (str) {
    const from = this.lastIndex || 0, m = exec.call(this, str);
    if (doc === undefined || String(str) === doc) patterns.add(this.source);   // not the tag-name escaping
    chars += (m ? m.index + m[0].length : String(str).length) - from;
    return m;
  };
  String.prototype.indexOf = function (needle, from) {
    const f = Math.max(0, from || 0), r = indexOf.call(this, needle, f);
    chars += (r === -1 ? this.length : r + String(needle).length) - f;
    return r;
  };
  try { run(); } finally { RegExp.prototype.exec = exec; String.prototype.indexOf = indexOf; }
  return { chars, patterns: [...patterns] };
}
const literal = (source) => !/(^|[^\\])[.*+?()[\]{}|^$]/.test(source);

test('1 MB of hostile input is scanned in a few linear passes, with literal searches only', () => {
  const cases = [
    ['<friendlyName>'.repeat(Math.floor(1e6 / 14)), (x) => X.tag(x, 'friendlyName')],
    ['<friendlyName '.repeat(Math.floor(1e6 / 14)), (x) => X.tag(x, 'friendlyName')],
    ['<service>'.repeat(Math.floor(1e6 / 9)), (x) => X.blocks(x, 'service')],
    ['<errorCode>'.repeat(Math.floor(1e6 / 11)) + '</errorCode>', (x) => X.tag(x, 'errorCode')]
  ];
  for (const [xml, run] of cases) {
    const cost = scanCost(() => run(xml), xml);
    assert.ok(cost.chars <= 3 * xml.length, 'scanned ' + cost.chars + ' chars of ' + xml.length);
    for (const p of cost.patterns) assert.ok(literal(p), 'not a literal search: /' + p + '/');
  }
});

test('the scan counter catches a quadratic scanner', () => {
  // The shape the old regex had: from every opening tag, look for the closing one to the end.
  const quadratic = (s) => { let at = -1; while ((at = s.indexOf('<service>', at + 1)) !== -1) s.indexOf('</service>', at); };
  const xml = '<service>'.repeat(20000);
  assert.ok(scanCost(() => quadratic(xml)).chars > 100 * xml.length);
  assert.equal(literal('[^>]*'), false);
  assert.equal(literal('<friendlyName'), true);
});
