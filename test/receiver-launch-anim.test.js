'use strict';
// The TV app's launch: the webOS splash was the mark and "SPRITZ" baked into a 1920x1080 PNG, which the TV
// scales and which read as blurry. It becomes a flat fill, and the app draws the mark's bubbles itself.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const root = path.join(__dirname, '..');
const DIR = path.join(root, 'webos-receiver');
const page = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');
const L = require('../webos-receiver/launch-anim.js');

// The mark's layout in a 512 box (bubbles.js mark(), the crisp branch): [cx, cy, R]
const LAYOUT = [[178, 205, 133], [363, 99, 49], [373, 368, 95]];
const SLOT = { x: 128, y: 88, size: 56 }; // .brand: left var(--safe), top 88px; #mark --m:56px

// Variant A, "Text first" (assessment-2026-12/tv-redesign/launch-home, chosen 2026-12-21): the Ready screen and the
// "You stopped here" card are readable from the first frame; only the three bubbles move, rising straight into the
// 56px mark in 0.8 s. A remote press during it acts (OK resumes); it no longer only skips the animation.
test('it is short: done by 0.8 s', () => {
  assert.ok(L.DURATION > 0.5 && L.DURATION <= 0.8, String(L.DURATION));
  assert.equal(L.frame(L.DURATION).done, true);
  assert.equal(L.frame(L.DURATION - 0.05).done, false);
});

test('text first: the wordmark and text are fully shown from t=0; only the mark waits for the bubbles', () => {
  for (const t of [0, 0.2, 0.5, L.DURATION]) { const f = L.frame(t); assert.deepEqual([f.word, f.text, f.wordX, f.textY], [1, 1, 0, 0], String(t)); }
  const f = L.frame(0);
  assert.equal(f.mark, 0);
  assert.ok(f.bubbles.every((b) => b.alpha === 0 || b.y - b.r > 1080), JSON.stringify(f.bubbles));
});

test('the page hides only the mark at launch, never the text or the full-screen home layer', () => {
  assert.equal(L.frame(0).home, undefined);
  const css = page.slice(page.indexOf('<style>'), page.indexOf('</style>'));
  assert.doesNotMatch(css, /html\.launching #home\s*\{/);
  assert.match(css, /html\.launching #home #mark\s*\{/);
  for (const sel of ['.wordmark', '.body', '#statusline']) assert.doesNotMatch(css, new RegExp('html\\.launching #home ' + sel.replace('.', '\\.')), sel);
});

test('the bubbles rise straight into the Ready screen mark slot, which then takes over; no centre-stage moment', () => {
  const k = SLOT.size / 512;
  for (let t = 0; t <= L.DURATION; t += 0.02) for (const b of L.frame(t).bubbles) assert.ok(b.r <= LAYOUT[b.i][2] * k + 0.01, 'never larger than in the mark ' + t);
  const f = L.frame(L.DURATION - 0.001);
  assert.equal(f.bubbles.length, 3);
  f.bubbles.forEach((b, i) => {
    assert.ok(Math.abs(b.x - (SLOT.x + LAYOUT[i][0] * k)) < 1, 'x ' + i);
    assert.ok(Math.abs(b.y - (SLOT.y + LAYOUT[i][1] * k)) < 1, 'y ' + i);
  });
  const end = L.frame(L.DURATION);
  assert.equal(end.bubbles.length, 0);
  assert.equal(end.mark, 1);
});

test('the page plays it once at launch; a cast skips it; a remote key skips it and still acts', () => {
  const at = (s) => { const i = page.indexOf(s); assert.ok(i >= 0, s); return i; };
  assert.ok(at('<script src="launch-anim.js"></script>') > at('<script src="bubbles.js"></script>'));
  assert.equal(page.match(/SpritzLaunch\.play\(/g).length, 1);
  const keys = page.slice(at("document.addEventListener('keydown'"));
  const line = keys.slice(0, 600).split('\n').find((l) => /launch\.skip\(\)/.test(l));
  assert.ok(line, 'a key skips it');
  assert.doesNotMatch(line, /return/, 'the key is not swallowed: it goes on to act');
  const load = page.slice(at('function load(m) {'));
  assert.match(load.slice(0, 300), /launch\.skip\(\)/, 'a cast skips it');
});

// PNG: IHDR at 16; IDAT chunks deflated; each row starts with a filter byte.
function pixels(file) {
  const b = fs.readFileSync(file), w = b.readUInt32BE(16), h = b.readUInt32BE(20), ct = b[25];
  const bpp = ct === 6 ? 4 : 3, idat = [];
  for (let o = 8; o < b.length;) { const n = b.readUInt32BE(o), t = b.toString('ascii', o + 4, o + 8); if (t === 'IDAT') idat.push(b.subarray(o + 8, o + 8 + n)); o += 12 + n; }
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, out = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), prev = y ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0, up = prev ? prev[x] : 0, c = prev && x >= bpp ? prev[x - bpp] : 0;
      let v = row[x];
      if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      out[y * stride + x] = v & 255;
    }
  }
  return { w, h, bpp, out };
}

test('the webOS splash is one flat colour, the page ground, so nothing is scaled and nothing jumps', () => {
  const info = JSON.parse(fs.readFileSync(path.join(DIR, 'appinfo.json'), 'utf8'));
  const { w, h, bpp, out } = pixels(path.join(DIR, info.splashBackground));
  assert.deepEqual([w, h], [1920, 1080]);
  const ground = /--ground:\s*(#[0-9a-f]{6})/i.exec(page)[1].toLowerCase();
  const rgb = [1, 3, 5].map((i) => parseInt(ground.slice(i, i + 2), 16));
  for (let p = 0; p < w * h; p += 997) assert.deepEqual([...out.subarray(p * bpp, p * bpp + 3)], rgb, 'pixel ' + p);
  assert.equal(info.bgColor.toLowerCase(), ground);
});
