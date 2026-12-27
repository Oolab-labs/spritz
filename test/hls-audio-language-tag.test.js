'use strict';

// A track's language tag is text from inside the film's file. It went as it was into ffmpeg's -var_stream_map,
// which splits on spaces and commas and has a `name:` key naming the folder the HLS output is written to: a
// file's own metadata could choose where ffmpeg wrote, just by being opened (2026-12 audit of rc.21).
// The whole of lanserver.js runs here, with the programs it starts stood in for.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const cp = require('child_process');
const os = require('os');
const fs = require('fs');
const path = require('path');

const PID = 999999;
let tag = 'eng', captured = [];
os.networkInterfaces = () => ({ en0: [{ family: 'IPv4', internal: false, address: '192.168.77.10', netmask: '255.255.255.0' }] });
cp.spawn = (bin, args) => {
  const c = new EventEmitter();
  c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.stdin = { on() {}, end() {}, write() {} };
  c.pid = PID; c.exitCode = null; c.killed = false;
  c.kill = () => { if (!c.killed) { c.killed = true; setImmediate(() => c.emit('close', null, 'SIGKILL')); } return true; };
  if (/ffprobe(\.exe)?$/.test(bin)) {
    setImmediate(() => {
      c.stdout.emit('data', JSON.stringify({ format: { duration: '600.0' }, streams: [
        { codec_type: 'video', codec_name: 'h264', width: 1280, height: 720, r_frame_rate: '24/1' },
        { codec_type: 'audio', codec_name: 'aac', channels: 2, tags: { language: 'eng' } },
        { codec_type: 'audio', codec_name: 'aac', channels: 2, tags: { language: tag } }] }));
      c.exitCode = 0; c.emit('close', 0, null);
    });
  } else captured.push({ bin, args });
  return c;
};
cp.execFileSync = () => { throw new Error('no programs in a test'); };
const kill = process.kill;
process.kill = (pid, sig) => (pid === PID ? true : kill.call(process, pid, sig));

const createLanServer = require('../src/main/lanserver.js');
const { langCode } = createLanServer;

async function mapFor(language) {
  tag = language; captured = [];
  const lan = createLanServer({});
  lan.serveHls(path.join(os.tmpdir(), 'film-' + Math.abs(hash(language)) + '.mkv'), () => {}, {});
  for (let i = 0; i < 100 && !captured.some((c) => c.args.includes('-var_stream_map')); i++) await new Promise((r) => setTimeout(r, 20));
  const ff = captured.find((c) => c.args.includes('-var_stream_map'));
  try { lan.teardown(); } catch (e) { /* nothing was listening */ }
  assert.ok(ff, 'ffmpeg was started with a variant map');
  return ff.args[ff.args.indexOf('-var_stream_map') + 1];
}
function hash(s) { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) | 0; return h; }

test('a language tag is a code: letters, digits and "-", or "und"', () => {
  assert.equal(langCode('eng'), 'eng');
  assert.equal(langCode('pt-BR'), 'pt-BR');
  assert.equal(langCode('pt_BR'), 'pt_BR', 'a saved choice of it is still matched');
  assert.equal(langCode('eng,name:../../x'), 'engnamex');
  assert.equal(langCode('a b\tc'), 'abc');
  assert.equal(langCode('"/\\:%'), 'und');
  assert.equal(langCode(''), 'und');
  assert.equal(langCode(undefined), 'und');
  assert.equal(langCode(null), 'und');
  assert.equal(langCode(7), '7');
  assert.equal(langCode('x'.repeat(200)).length, 35);
});

for (const hostile of ['eng,name:DEMO', 'eng name:DEMO', 'eng,name:../../../outside', 'fre a:0,agroup:aud', 'eng\t,name:x', 'en"g']) {
  test('the variant map has one variant per stream and no key from the tag ' + JSON.stringify(hostile), async () => {
    const map = await mapFor(hostile);
    const variants = map.split(/[ \t]+/);
    assert.equal(variants.length, 3, map); // the picture and two audio tracks
    assert.equal(variants[0], 'v:0,agroup:aud');
    assert.equal(variants[1], 'a:0,agroup:aud,language:eng,default:yes');
    const keys = variants[2].split(',').map((kv) => kv.split(':')[0]);
    assert.deepEqual(keys, ['a', 'agroup', 'language'], map);
    assert.match(variants[2], /^a:1,agroup:aud,language:[A-Za-z0-9-]+$/);
  });
}

test('an ordinary tag is passed as it is', async () => {
  assert.equal((await mapFor('fre')).split(' ')[2], 'a:1,agroup:aud,language:fre');
});

test('the tag is cleaned where it is read, so no other use of it gets the file\'s own text', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/main/lanserver.js'), 'utf8');
  assert.match(src, /lang = langCode\(tg\.language\)/);
  assert.doesNotMatch(src, /lang = tg\.language/);
});
