'use strict';
// Measured on the LG (2026-12-21): a torrent cast to the Spritz TV app never got its end marker. The packager
// (ffmpeg) reads the torrent through Spritz's own local source proxy with -xerror, and it was also given
// -reconnect_at_eof. At the true end of the file that makes ffmpeg reconnect past the end, retry for about 8 s,
// then report an input/output error; -xerror turns that into exit 251, and a playlist whose producer did not exit
// cleanly is never finished. The TV then waits on the film's last second for good: no end, no Up next.
//
// The proxy already turns a read that ends early into a connection reset (lanserver serveDlnaProxy, `fatal`),
// which plain -reconnect handles, so through the proxy -reconnect_at_eof is not needed.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn, execFileSync } = require('child_process');
const { receiverInputOptions } = require('../src/main/lanserver');

test('through the local source proxy, the packager does not reconnect at the end of the file', () => {
  const proxied = receiverInputOptions('http://127.0.0.1:5000/dlna/tok/source', { viaProxy: true, finalize: true });
  assert.ok(proxied.includes('-reconnect') && proxied.includes('-xerror'));
  assert.ok(!proxied.includes('-reconnect_at_eof'));
  const direct = receiverInputOptions('http://localhost:6000/webtorrent/x/film.mkv', { viaProxy: false, finalize: true });
  assert.ok(direct.includes('-reconnect_at_eof'), 'a direct read of a server that may end a body early keeps it');
  assert.deepEqual(receiverInputOptions('/films/film.mkv', { finalize: false }), [], 'a local file needs none');
});

const { tool } = require('./helpers/ffmpeg'); // where this computer keeps one, if it has one
const FFMPEG = tool('ffmpeg');
test('a real ffmpeg with those options reads a served film to its end and exits cleanly', { skip: !FFMPEG && 'ffmpeg not installed', timeout: 60000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-eof-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const film = path.join(dir, 'film.mkv');
  execFileSync(FFMPEG, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=10:duration=3',
    '-f', 'lavfi', '-i', 'sine=duration=3', '-c:v', 'libx264', '-g', '10', '-c:a', 'aac', '-shortest', film]);
  const body = fs.readFileSync(film);
  // Answers ranges like the proxy does; a range at or past the end is unsatisfiable.
  const server = http.createServer((req, res) => {
    const m = /^bytes=(\d+)-/.exec(req.headers.range || '');
    const from = m ? Number(m[1]) : 0;
    if (from >= body.length) { res.writeHead(416, { 'Content-Range': 'bytes */' + body.length }); return res.end(); }
    res.writeHead(m ? 206 : 200, { 'Content-Length': body.length - from, 'Accept-Ranges': 'bytes',
      ...(m ? { 'Content-Range': 'bytes ' + from + '-' + (body.length - 1) + '/' + body.length } : {}) });
    res.end(body.subarray(from));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/dlna/tok/source';
  const started = Date.now();
  const code = await new Promise((resolve) => {
    const ff = spawn(FFMPEG, ['-nostdin', '-loglevel', 'error', ...receiverInputOptions(url, { viaProxy: true, finalize: true }),
      '-ss', '1', '-i', url, '-map', '0:v:0', '-map', '0:a:0', '-c', 'copy', '-f', 'null', '-']);
    ff.on('close', resolve);
  });
  assert.equal(code, 0, 'exit 251 here is the open playlist seen on the LG');
  assert.ok(Date.now() - started < 5000, 'no retries past the end');
});
