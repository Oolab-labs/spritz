'use strict';
// The TV app's launch: the webOS splash was the mark and "SPRITZ" baked into a 1920x1080 PNG, which the TV
// scales and which read as blurry. It becomes a flat fill, and the app plays concept A of
// assessment-2026-12/tv-launch-anim (chosen 2026-12-09): three bubbles rise, settle into the mark at the
// centre, then glide to the Ready screen's mark slot; the wordmark and text fade in.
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

test('it is short: done by 2.5 s', () => {
  assert.ok(L.DURATION > 1.5 && L.DURATION <= 2.5, String(L.DURATION));
  assert.equal(L.frame(L.DURATION).done, true);
  assert.equal(L.frame(L.DURATION - 0.05).done, false);
});

test('it opens on an empty screen: no bubble, mark, wordmark or text visible at t=0', () => {
  const f = L.frame(0);
  assert.ok(f.bubbles.every((b) => b.alpha === 0 || b.y - b.r > 1080), JSON.stringify(f.bubbles));
  assert.deepEqual([f.mark, f.word, f.text], [0, 0, 0]);
});

// Measured on the LG (2026-12-09): fading the full-screen #home (gradients, 4K layer) dropped the second half to
// 20-30 fps. Its background stays put (the splash is the same ground); only the small pieces fade.
test('the full-screen home layer is never faded; the page hides only its pieces', () => {
  assert.equal(L.frame(0).home, undefined);
  const css = page.slice(page.indexOf('<style>'), page.indexOf('</style>'));
  assert.doesNotMatch(css, /html\.launching #home\s*\{/);
  for (const sel of ['#mark', '.wordmark', '.body', '#statusline']) assert.match(css, new RegExp('html\\.launching #home ' + sel.replace('.', '\\.')), sel);
});

test('the three bubbles settle into the mark at the centre before the glide', () => {
  const f = L.frame(L.GLIDE[0] - 0.01);
  assert.equal(f.bubbles.length, 3);
  const k = L.BIG / 512;
  f.bubbles.forEach((b, i) => {
    assert.ok(Math.abs(b.x - (L.CENTER.x + LAYOUT[i][0] * k)) < 1.5, 'x ' + i);
    assert.ok(Math.abs(b.y - (L.CENTER.y + LAYOUT[i][1] * k)) < 1.5, 'y ' + i);
    assert.ok(Math.abs(b.r - LAYOUT[i][2] * k) < 0.5, 'r ' + i);
    assert.equal(b.alpha, 1);
  });
});

test('the glide ends exactly on the Ready screen mark slot, which then takes over', () => {
  const f = L.frame(L.GLIDE[1] - 0.001), k = SLOT.size / 512;
  f.bubbles.forEach((b, i) => {
    assert.ok(Math.abs(b.x - (SLOT.x + LAYOUT[i][0] * k)) < 1, 'x ' + i);
    assert.ok(Math.abs(b.y - (SLOT.y + LAYOUT[i][1] * k)) < 1, 'y ' + i);
  });
  const end = L.frame(L.GLIDE[1] + 0.01);
  assert.equal(end.bubbles.length, 0);
  assert.equal(end.mark, 1);
});

test('the mark, wordmark and text are fully shown at the end', () => {
  const f = L.frame(L.DURATION);
  assert.deepEqual([f.word, f.text, f.mark], [1, 1, 1]);
});

test('bubbles are never drawn larger than their sprite (no upscaling blur)', () => {
  for (let t = 0; t <= L.DURATION; t += 0.02) for (const b of L.frame(t).bubbles) assert.ok(b.r <= LAYOUT[b.i][2] * L.BIG / 512 + 0.01, t + ' ' + b.i);
});

test('the page plays it once at launch; a remote key or a cast skips to the end', () => {
  const at = (s) => { const i = page.indexOf(s); assert.ok(i >= 0, s); return i; };
  assert.ok(at('<script src="launch-anim.js"></script>') > at('<script src="bubbles.js"></script>'));
  assert.equal(page.match(/SpritzLaunch\.play\(/g).length, 1);
  const keys = page.slice(at("document.addEventListener('keydown'"));
  assert.match(keys.slice(0, 400), /launch\.skip\(\)/, 'first thing a key does is skip');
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
