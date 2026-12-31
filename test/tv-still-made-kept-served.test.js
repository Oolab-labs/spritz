'use strict';

// The TV's home screen is to show the frame where you stopped, at full size. This is the Mac's half, and nothing shows
// yet: the picture is made, kept in memory under a token, and served to whoever holds that token.
//
//   made    one JPEG, 1920x1080, the film fitted inside that shape with black bars; an HDR film has its colours turned
//           or gets no picture; over 600 KB it is tried once more, coarser, and then given up. Made as gently as the
//           small one: low priority, two threads, hardware decoding.
//   kept    in memory only, about 24 pictures or 6 MB, the oldest first to go. A token names a picture for one film on
//           one TV; a newer picture for the same film retires the old token.
//   served  GET /still/<token>.jpg from a table. It reads no file and starts no program, tells a web page in a browser
//           nothing (no Access-Control-Allow-Origin), and outlives the end of a cast.
//
// The real carry-frame.js, tv-stills.js and LAN server. Stand-in ffmpeg processes to see what is asked of them; the real
// ffmpeg, where this computer has one, to see what comes out.

const cp = require('child_process');
const realSpawn = cp.spawn;
let spawned = 0;
cp.spawn = function (...a) { spawned++; return realSpawn.apply(this, a); }; // before the server is loaded: it takes spawn at load

const os = require('os');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { EventEmitter } = require('events');
const { execFileSync } = require('child_process');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const F = require('../src/main/carry-frame');
const { createStills, MAX_ONE } = require('../src/main/tv-stills');
const createLanServer = require('../src/main/lanserver');
const { tool } = require('./helpers/ffmpeg');

const jpeg = (n, fill = 7) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(Math.max(0, n - 6), fill), Buffer.from([0xff, 0xd9])]);
const tick = () => new Promise((r) => setImmediate(r));
// Wait for something that is on its way (a file being looked at, a program being started), not for a number of turns.
async function until(what, cond, ms = 5000) { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) assert.fail('waited ' + ms + ' ms for: ' + what); await new Promise((r) => setTimeout(r, 5)); } }

function request(url, method = 'GET') {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    // `path` is given as written: a client that tidies /../ away would hide what this test is for.
    const req = http.request({ host: u.hostname, port: u.port, method, path: url.slice(u.origin.length) }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject); req.end();
  });
}
async function withLan(fn) {
  const lan = createLanServer({});
  const server = await new Promise((res) => lan.ensureServer(res));
  try { await fn({ lan, base: 'http://127.0.0.1:' + server.address().port }); } finally { lan.teardown(); }
}

// ---- served ----

test('a token gives the picture, as a JPEG, and says nothing to a web page', async () => {
  await withLan(async ({ lan, base }) => {
    const bytes = jpeg(4000), token = lan.stills.put('tv1|film1', bytes);
    assert.match(token, /^[0-9a-f]{32}$/);
    const r = await request(base + '/still/' + token + '.jpg');
    assert.equal(r.status, 200);
    assert.ok(r.body.equals(bytes), 'the bytes that were put');
    assert.equal(r.headers['content-type'], 'image/jpeg');
    assert.equal(r.headers['content-length'], String(bytes.length));
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal(r.headers['access-control-allow-origin'], undefined, 'a page in a browser must not be able to read it');
    const h = await request(base + '/still/' + token + '.jpg', 'HEAD');
    assert.equal(h.status, 200); assert.equal(h.body.length, 0); assert.equal(h.headers['content-length'], String(bytes.length));
  });
});

test('anything but the exact address of a picture that is there gives 404', async () => {
  await withLan(async ({ lan, base }) => {
    const token = lan.stills.put('tv1|film1', jpeg(500));
    const other = 'a'.repeat(32);
    for (const p of [
      '/still/' + other + '.jpg',                       // the right shape, no such picture
      '/still/' + token.toUpperCase() + '.jpg',         // uppercase
      '/still/' + token,                                // no .jpg
      '/still/' + token + '.jpg/x',                     // more after it
      '/still/x/' + token + '.jpg',                     // more before it
      '/still/' + token + '.jpg?x=1',                   // a question
      '/still/' + token + '%2ejpg',                     // an encoded dot
      '/still/%2e%2e/file/' + token,                    // a way out, encoded
      '/still/../file/' + token,                        // a way out
      '/still/' + token.slice(0, 31) + '.jpg',          // too short
      '/still/' + token + 'a.jpg',                      // too long
      '/still/'
    ]) {
      const r = await request(base + p);
      assert.equal(r.status, 404, p);
      assert.equal(r.headers['access-control-allow-origin'], undefined, p);
      assert.equal(r.body.length, 0, p);
    }
    for (const m of ['POST', 'PUT', 'DELETE', 'OPTIONS']) {
      const r = await request(base + '/still/' + token + '.jpg', m);
      assert.equal(r.status, 404, m);
      assert.equal(r.headers['access-control-allow-origin'], undefined, m + ': no permission for a browser either');
    }
  });
});

test('asking for a picture starts no program, however it is asked', async () => {
  await withLan(async ({ lan, base }) => {
    const token = lan.stills.put('tv1|film1', jpeg(500));
    const before = spawned;
    for (const p of ['/still/' + token + '.jpg', '/still/' + 'b'.repeat(32) + '.jpg', '/still/../file/x', '/still/']) await request(base + p);
    assert.equal(spawned, before);
  });
});

test('the pictures outlive the end of a cast, and go when the server is shut', async () => {
  await withLan(async ({ lan, base }) => {
    const token = lan.stills.put('tv1|film1', jpeg(500));
    lan.cancelActive();
    assert.equal((await request(base + '/still/' + token + '.jpg')).status, 200, 'a film stopping must not empty the home screen');
    lan.teardown();
    assert.equal(lan.stills.get(token), null);
  });
});

// ---- kept ----

test('only a JPEG of a sane size is kept', () => {
  const s = createStills();
  assert.equal(s.put('tv|f', Buffer.from('not a picture at all')), null);
  assert.equal(s.put('tv|f', jpeg(MAX_ONE + 1)), null, 'over 600 KB');
  assert.equal(s.put('tv|f', 'text'), null);
  assert.equal(s.put('', jpeg(100)), null, 'it must be the picture of something');
  assert.equal(MAX_ONE, 600 * 1024);
  assert.match(s.put('tv|f', jpeg(MAX_ONE)), /^[0-9a-f]{32}$/);
});

test('a newer picture of the same film retires the old address', () => {
  const s = createStills();
  const a = s.put('tv1|film1', jpeg(100, 1)), b = s.put('tv1|film1', jpeg(100, 2));
  assert.notEqual(a, b);
  assert.equal(s.get(a), null);
  assert.equal(s.get(b)[4], 2);
  assert.equal(s.size(), 1);
});

test('the oldest goes first: 24 pictures, or 6 MB', () => {
  const s = createStills();
  const tokens = []; for (let i = 0; i < 25; i++) tokens.push(s.put('tv|' + i, jpeg(1000)));
  assert.equal(s.size(), 24);
  assert.equal(s.get(tokens[0]), null, 'the first one put');
  assert.ok(s.get(tokens[24]));
  const big = createStills(); const t = [];
  for (let i = 0; i < 12; i++) t.push(big.put('tv|' + i, jpeg(MAX_ONE)));   // 12 x 600 KB = 7.2 MB
  assert.ok(big.bytes() <= 6 * 1024 * 1024);
  assert.equal(big.get(t[0]), null); assert.ok(big.get(t[11]));
});

test('pictures go with the film, with the TV, and with an offer that no longer has them', () => {
  const s = createStills();
  const a = s.put('tv1|film1', jpeg(100)), b = s.put('tv1|film2', jpeg(100)), c = s.put('tv2|film1', jpeg(100)), d = s.put('tv1|film3', jpeg(100));
  s.drop('tv1|film1');                       // Remove on one film
  assert.equal(s.get(a), null); assert.ok(s.get(b));
  s.keep('tv1|', ['tv1|film3']);             // a newer list for that TV has only film3
  assert.equal(s.get(b), null); assert.ok(s.get(d)); assert.ok(s.get(c), 'another TV is not touched');
  s.dropAll('tv2|');                         // that TV is forgotten
  assert.equal(s.get(c), null);
  assert.equal(s.size(), 1);
  assert.equal(s.get('nonsense'), null); assert.equal(s.get(undefined), null);
});

// ---- made ----

function heldSpawn() {
  const started = [];
  const spawn = (bin, args) => {
    const child = new EventEmitter(); child.stdout = new EventEmitter(); child.kill = () => { child.killed = true; }; child.pid = 5000 + started.length;
    started.push({ args, child });
    return child;
  };
  const finish = (i, bytes, code = 0) => { if (bytes) started[i].child.stdout.emit('data', bytes); started[i].child.emit('close', code); };
  return { spawn, started, finish };
}
const arg = (args, name) => args[args.indexOf(name) + 1];

test('the big picture is asked for gently, 1920x1080 with bars, and comes back as bytes', async () => {
  const h = heldSpawn(), lowered = [];
  const p = F.grabStill('/films/F.mkv', 2530.4, { spawn: h.spawn, ffmpeg: 'ff', setPriority: (pid, n) => lowered.push([pid, n]) });
  const args = h.started[0].args;
  assert.equal(arg(args, '-threads'), '2');
  assert.equal(arg(args, '-hwaccel'), process.platform === 'darwin' ? 'videotoolbox' : 'auto');
  assert.ok(args.indexOf('-threads') < args.indexOf('-i') && args.indexOf('-hwaccel') < args.indexOf('-i'));
  assert.equal(arg(args, '-ss'), '2530');
  assert.equal(arg(args, '-q:v'), '5');
  assert.match(arg(args, '-vf'), /scale=1920:1080:force_original_aspect_ratio=decrease/);
  assert.match(arg(args, '-vf'), /pad=1920:1080:\(ow-iw\)\/2:\(oh-ih\)\/2/);
  assert.deepEqual(lowered, [[5000, 10]]);
  const bytes = jpeg(150000);
  h.finish(0, bytes);
  const out = await p;
  assert.ok(Buffer.isBuffer(out) && out.equals(bytes));
});

test('over 600 KB it is tried once more, coarser, and then given up', async () => {
  const h = heldSpawn(), opts = { spawn: h.spawn, ffmpeg: 'ff', setPriority() {} };
  const p = F.grabStill('/films/F.mkv', 10, opts);
  h.finish(0, jpeg(600 * 1024 + 10)); await until('the second try', () => h.started.length === 2);
  assert.equal(arg(h.started[1].args, '-q:v'), '9');
  assert.ok(h.started[1].args.includes('-hwaccel'), 'read the same way: the film was readable, only the picture too large');
  h.finish(1, jpeg(300000));
  assert.equal((await p).length, 300000);

  const h2 = heldSpawn();
  const p2 = F.grabStill('/films/F.mkv', 10, { spawn: h2.spawn, ffmpeg: 'ff', setPriority() {} });
  h2.finish(0, jpeg(700000)); await until('the second try', () => h2.started.length === 2);
  h2.finish(1, jpeg(650000));
  assert.equal(await p2, null);
  assert.equal(h2.started.length, 2, 'and no third');
});

test('where the graphics hardware gives nothing, the processor alone reads the film once more', async () => {
  const h = heldSpawn(), o = { spawn: h.spawn, ffmpeg: 'ff', setPriority() {} };
  const p = F.grabStill('/films/F.mkv', 10, o);
  assert.ok(h.started[0].args.includes('-hwaccel'), 'first through the hardware');
  h.finish(0, null, 1); await until('the second way', () => h.started.length === 2);
  assert.ok(!h.started[1].args.includes('-hwaccel'), 'then without it');
  assert.equal(arg(h.started[1].args, '-threads'), '2', 'still two threads');
  assert.equal(arg(h.started[1].args, '-q:v'), '5');
  h.finish(1, jpeg(1000));
  assert.equal((await p).length, 1000);
  // Too large that way as well: one coarser try the same way, and that is all.
  const h2 = heldSpawn(), p2 = F.grabStill('/films/F.mkv', 10, { spawn: h2.spawn, ffmpeg: 'ff', setPriority() {} });
  h2.finish(0, null, 1); await until('the second way', () => h2.started.length === 2);
  h2.finish(1, jpeg(700000)); await until('the coarser try', () => h2.started.length === 3);
  assert.ok(!h2.started[2].args.includes('-hwaccel')); assert.equal(arg(h2.started[2].args, '-q:v'), '9');
  h2.finish(2, jpeg(500));
  assert.equal((await p2).length, 500);
  assert.equal(h2.started.length, 3);
});

test('an HDR film has its colours turned, or gets no picture', async () => {
  const h = heldSpawn();
  assert.equal(await F.grabStill('/films/H.mkv', 10, { spawn: h.spawn, ffmpeg: 'ff', setPriority() {}, hdr: true, canTonemap: false }), null);
  assert.equal(h.started.length, 0, 'no flat grey picture is made at all');
  const p = F.grabStill('/films/H.mkv', 10, { spawn: h.spawn, ffmpeg: 'ff', setPriority() {}, hdr: true, canTonemap: true });
  const vf = arg(h.started[0].args, '-vf');
  assert.match(vf, /tonemap/);
  assert.ok(vf.indexOf('tonemap') < vf.indexOf('pad='), 'the colours are turned before the bars are added');
  h.finish(0, jpeg(1000)); assert.ok(await p);
});

test('nothing is made of a link, a bad time, or what is not a JPEG', async () => {
  const h = heldSpawn(), o = { spawn: h.spawn, ffmpeg: 'ff', setPriority() {} };
  assert.equal(await F.grabStill('http://example.test/film.mkv', 10, o), null);
  assert.equal(await F.grabStill('/films/F.mkv', -1, o), null);
  assert.equal(await F.grabStill('/films/F.mkv', NaN, o), null);
  assert.equal(h.started.length, 0);
  // What comes out is not a JPEG, both ways: no picture, after two tries and no more.
  const p = F.grabStill('/films/F.mkv', 10, o); h.finish(0, Buffer.from('<html>no</html>'));
  await until('the second way', () => h.started.length === 2); h.finish(1, Buffer.from('<html>no</html>'));
  assert.equal(await p, null);
  assert.equal(h.started.length, 2);
  // ffmpeg says it failed, both ways.
  const q = F.grabStill('/films/F.mkv', 10, o); h.finish(2, jpeg(1000), 1);
  await until('the second way', () => h.started.length === 4); h.finish(3, jpeg(1000), 1);
  assert.equal(await q, null, 'ffmpeg said it failed');
  assert.equal(h.started.length, 4);
});

test('big pictures wait their turn with the small ones, and a film is done once per place', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-still-key-')); const film = path.join(dir, 'F.mkv'); fs.writeFileSync(film, 'x'.repeat(100));
  try {
    const h = heldSpawn(), cache = F.createCache(8), o = { spawn: h.spawn, ffmpeg: 'ff', setPriority() {} };
    const small = cache.frame(film, 100, o), big = cache.still(film, 100, o), again = cache.still(film, 100.9, o);
    await until('the small picture to start', () => h.started.length === 1);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(h.started.length, 1, 'one program at a time: the big one waits');
    h.finish(0, jpeg(100)); await small; await until('the big picture to start', () => h.started.length === 2);
    h.finish(1, jpeg(2000)); const b = await big;
    assert.equal(b.length, 2000);
    assert.equal(await again, b, 'the same second of the same file: the same picture, not made twice');
    assert.equal(h.started.length, 2);
    // The file changed (another size): a new picture.
    fs.writeFileSync(film, 'y'.repeat(200));
    const changed = cache.still(film, 100, o); await until('a new picture for the changed file', () => h.started.length === 3);
    h.finish(2, jpeg(3000)); assert.equal((await changed).length, 3000);
    // A file that is gone: no picture, and nothing started.
    assert.equal(await cache.still(path.join(dir, 'gone.mkv'), 5, o), null);
    assert.equal(h.started.length, 3);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---- made, by the real ffmpeg ----

const ffmpeg = tool('ffmpeg'), ffprobe = tool('ffprobe');
const real = { skip: !ffmpeg || !ffprobe ? 'no ffmpeg on this computer' : false };
const sizeOf = (file) => execFileSync(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim();
// The average brightness (0 to 255) of a strip of the picture.
const why = (film, at, o = {}) => { // ffmpeg's own last words for the same command, when no picture came out
  let said = '';
  for (const hardware of [true, false]) {
    const r = cp.spawnSync(ffmpeg, F.stillArgs(film, at, 5, { ...o, hardware }), { timeout: 30000 });
    said += '\n[' + (hardware ? 'hardware' : 'processor') + ', exit ' + r.status + ', ' + (r.stdout ? r.stdout.length : 0) + ' bytes] ' + String(r.stderr || '').replace(/\r/g, '').split('\n').filter((l) => !/^\s*(lib[a-z]+ |configuration:|built with|ffmpeg version|Stream mapping|Press \[q\]|\s+(Metadata|Duration|Stream #|encoder|DURATION))/.test(l)).join('\n').slice(0, 2500);
  }
  return said;
};
const brightness = (file, crop) => execFileSync(ffmpeg, ['-v', 'error', '-i', file, '-vf', 'crop=' + crop + ',scale=1:1', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'])[0];

test('a wide film comes out 1920x1080 with black bars above and below', real, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-still-'));
  try {
    const film = path.join(dir, 'wide.mkv'), out = path.join(dir, 'still.jpg');
    // 2.39:1, a bright moving pattern, 3 s.
    execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1912x800:rate=24', '-t', '3', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', film]);
    const bytes = await F.grabStill(film, 1, { spawn: realSpawn, ffmpeg });
    assert.ok(Buffer.isBuffer(bytes), 'no picture came out of a wide film:' + (bytes ? '' : why(film, 1)));
    assert.ok(bytes[0] === 0xff && bytes[1] === 0xd8, 'a JPEG');
    assert.ok(bytes.length <= 600 * 1024);
    fs.writeFileSync(out, bytes);
    assert.equal(sizeOf(out), '1920,1080');
    assert.ok(brightness(out, '1920:100:0:0') < 24, 'the top is black');
    assert.ok(brightness(out, '1920:100:0:980') < 24, 'the bottom is black');
    assert.ok(brightness(out, '1920:200:0:440') > 60, 'the film is in the middle');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a 10-bit film, and a narrow one, also come out 1920x1080', real, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-still-'));
  try {
    const tall = path.join(dir, 'tall.mkv'), out = path.join(dir, 'still.jpg');
    execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=960x1080:rate=24', '-t', '2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p10le', tall]);
    const bytes = await F.grabStill(tall, 1, { spawn: realSpawn, ffmpeg });
    assert.ok(Buffer.isBuffer(bytes), 'no picture came out of a 10-bit film:' + (bytes ? '' : why(tall, 1)));
    fs.writeFileSync(out, bytes);
    assert.equal(sizeOf(out), '1920,1080');
    assert.ok(brightness(out, '200:1080:0:0') < 24, 'black on the left');
    assert.ok(brightness(out, '200:1080:1720:0') < 24, 'black on the right');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a film marked HDR comes out turned where this ffmpeg can turn it', real, async (t) => {
  let filters = '';
  try { filters = execFileSync(ffmpeg, ['-hide_banner', '-filters'], { encoding: 'utf8' }); } catch (e) {}
  if (!/ zscale /.test(filters) || !/ tonemap /.test(filters)) return t.skip('this ffmpeg has no zscale or tonemap: such a film gets no picture, which the test above holds');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-still-'));
  try {
    const film = path.join(dir, 'hdr.mkv'), out = path.join(dir, 'still.jpg');
    // The encoder's own options, so that every frame says what its colours are, as a real HDR film's do. With only
    // ffmpeg's -color_* options the frames said "unknown", and the colour step then had no way through (zscale: "no
    // path between colorspaces"): that was this test's fault, found on the first ffmpeg that could run the step.
    execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=24', '-t', '2', '-c:v', 'libx265', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p10le',
      '-x265-params', 'colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc:range=limited', '-color_primaries', 'bt2020', '-color_trc', 'smpte2084', '-colorspace', 'bt2020nc', '-color_range', 'tv', film]);
    const tags = execFileSync(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-read_intervals', '%+#1', '-show_entries', 'frame=color_transfer,color_primaries', '-of', 'default=nw=1', film], { encoding: 'utf8' });
    assert.match(tags, /color_transfer=smpte2084/, 'the test film\'s frames must say they are HDR, or this test is about nothing: ' + tags.trim());
    assert.match(tags, /color_primaries=bt2020/, tags.trim());
    const bytes = await F.grabStill(film, 1, { spawn: realSpawn, ffmpeg, hdr: true, canTonemap: true, timeoutMs: 20000 });
    assert.ok(Buffer.isBuffer(bytes), 'no picture came out of a film marked HDR:' + (bytes ? '' : why(film, 1, { hdr: true })));
    fs.writeFileSync(out, bytes);
    assert.equal(sizeOf(out), '1920,1080');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
