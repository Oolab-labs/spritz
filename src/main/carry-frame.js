'use strict';
// "You stopped here" on the TV: one small frame from the spot, for the card (mockup next/tv-next.html `carryon`).
// Grabbed by ffmpeg from a LOCAL file only and sent inside the offer as a JPEG data URL, so the TV fetches nothing
// and no new address is served. Any failure (no ffmpeg, a slow disk, not a JPEG, too large) is just no frame.
const os = require('os');
const { isLocalPath } = require('./local-path');
// The maker runs behind everything else on the Mac, which may be playing a film from this very disk or converting one for
// a TV: low priority, two threads, and the video decoded by the graphics hardware where there is some (VideoToolbox on
// the Mac; elsewhere whichever ffmpeg finds, and it falls back to the processor by itself). The recipe of credits.js.
// Measured for one frame of a 4K film: 8.3 s of processor time at full tilt, 0.5 s this way, in the same second of clock
// time. See test/carry-frame-gentle.test.js.
const HWACCEL = process.platform === 'darwin' ? 'videotoolbox' : 'auto';
const PRIORITY = 10;
const MAX_BYTES = 48 * 1024;          // a 360-wide JPEG is ~15-30 KB
const TIMEOUT_MS = 8000;
const FRAME_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
const MAX_URL = 'data:image/jpeg;base64,'.length + Math.ceil(MAX_BYTES / 3) * 4;

function grab(file, time, { spawn, ffmpeg, timeoutMs = TIMEOUT_MS, setPriority = os.setPriority } = {}) {
  return new Promise((resolve) => {
    if (!isLocalPath(file) || !Number.isFinite(time) || time < 0 || !spawn || !ffmpeg) return resolve(null);
    let ff;
    try {
      ff = spawn(ffmpeg, ['-threads', '2', '-hwaccel', HWACCEL, '-ss', String(Math.floor(time)), '-i', file, '-frames:v', '1',
        '-vf', 'scale=360:-2', '-q:v', '4', '-f', 'mjpeg', 'pipe:1'], { timeout: timeoutMs });
    } catch (e) { return resolve(null); }
    try { setPriority(ff.pid, PRIORITY); } catch (e) { /* not allowed here: the picture is still made */ }
    const chunks = []; let bytes = 0, done = false;
    const finish = (v) => { if (done) return; done = true; clearTimeout(timer); resolve(v); };
    const timer = setTimeout(() => { try { ff.kill('SIGKILL'); } catch (e) {} finish(null); }, timeoutMs);
    ff.stdout.on('data', (d) => {
      if (done) return;
      bytes += d.length;
      if (bytes > MAX_BYTES) { try { ff.kill('SIGKILL'); } catch (e) {} return finish(null); }
      chunks.push(d);
    });
    ff.on('error', () => finish(null));
    ff.on('close', (code) => {
      const buf = Buffer.concat(chunks);
      if (code !== 0 || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return finish(null);
      finish('data:image/jpeg;base64,' + buf.toString('base64'));
    });
  });
}

// One grab per file and spot (to the second): the offer is re-sent on every connect and after every stop.
// And one grab at a time, in the order they were asked for: a home screen with eight films used to start eight ffmpegs
// together. main.js keeps one cache for all TVs, so this is one at a time for all of them.
function createCache(max = 8) {
  const m = new Map();
  let line = Promise.resolve();
  return {
    frame(file, time, opts) {
      const key = file + '|' + Math.floor(time);
      if (m.has(key)) return m.get(key);
      const p = line.then(() => grab(file, time, opts));
      line = p.then(() => {}, () => {});
      m.set(key, p);
      if (m.size > max) m.delete(m.keys().next().value);
      p.then((v) => { if (v === null) m.delete(key); }); // a failed grab may be tried again later
      return p;
    }
  };
}

const valid = (s) => typeof s === 'string' && s.length <= MAX_URL && FRAME_RE.test(s);

module.exports = { grab, createCache, valid, MAX_BYTES, MAX_URL };
