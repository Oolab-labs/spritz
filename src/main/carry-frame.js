'use strict';
// "You stopped here" on the TV: one small frame from the spot, for the card (mockup next/tv-next.html `carryon`).
// Grabbed by ffmpeg from a LOCAL file only and sent inside the offer as a JPEG data URL, so the TV fetches nothing
// and no new address is served. Any failure (no ffmpeg, a slow disk, not a JPEG, too large) is just no frame.
const os = require('os');
const fs = require('fs');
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

// The big picture, for the TV's home screen: the same frame at 1920x1080, as bytes. The film is fitted inside that shape
// with black bars where it is wider or narrower, the way the TV will show the film itself, so nothing moves when the
// film takes over. Quality 5 is about 150 KB; over 600 KB it is tried once more, coarser, and then given up.
// An HDR film read as it is comes out flat and grey: its colours are turned where this ffmpeg can (`canTonemap`, which
// lanserver.js finds out), and otherwise it gets no picture at all. Made as gently as the small one.
// Where reading the film through the graphics hardware gives nothing, it is read once more by the processor alone: on a
// PC `-hwaccel auto` does not always fall back by itself (a 10-bit film gave no picture on the Windows test machine).
const STILL_W = 1920, STILL_H = 1080;
const STILL_MAX_BYTES = 600 * 1024;   // tv-stills.js refuses more
const STILL_TIMEOUT_MS = 12000;
const FIT = `scale=${STILL_W}:${STILL_H}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${STILL_W}:${STILL_H}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,format=yuvj420p`;
const TURN = 'zscale=t=linear:npl=100,format=gbrpf32le,tonemap=tonemap=hable:desat=0,zscale=p=bt709:t=bt709:m=bt709:r=tv,format=yuv420p';

const stillArgs = (file, time, quality, { hdr = false, hardware = true } = {}) => ['-threads', '2', ...(hardware ? ['-hwaccel', HWACCEL] : []),
  '-ss', String(Math.floor(time)), '-i', file, '-frames:v', '1', '-vf', (hdr ? TURN + ',' : '') + FIT, '-q:v', String(quality), '-f', 'mjpeg', 'pipe:1'];

function stillOnce(file, time, quality, hardware, { spawn, ffmpeg, timeoutMs = STILL_TIMEOUT_MS, setPriority = os.setPriority, hdr = false }) {
  return new Promise((resolve) => {
    let ff;
    try { ff = spawn(ffmpeg, stillArgs(file, time, quality, { hdr, hardware }), { timeout: timeoutMs }); }
    catch (e) { return resolve({ bytes: null }); }
    try { setPriority(ff.pid, PRIORITY); } catch (e) { /* not allowed here: the picture is still made */ }
    const chunks = []; let bytes = 0, done = false;
    const finish = (v) => { if (done) return; done = true; clearTimeout(timer); resolve(v); };
    const timer = setTimeout(() => { try { ff.kill('SIGKILL'); } catch (e) {} finish({ bytes: null }); }, timeoutMs);
    ff.stdout.on('data', (d) => {
      if (done) return;
      bytes += d.length;
      if (bytes > STILL_MAX_BYTES) { try { ff.kill('SIGKILL'); } catch (e) {} return finish({ bytes: null, tooBig: true }); }
      chunks.push(d);
    });
    ff.on('error', () => finish({ bytes: null }));
    ff.on('close', (code) => {
      const buf = Buffer.concat(chunks);
      if (code !== 0 || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return finish({ bytes: null });
      finish({ bytes: buf });
    });
  });
}
// Is it an HDR film? Its first frame says: the PQ curve (HDR10, Dolby Vision's base) or the HLG one. Asked of the
// frame, not of the stream: a stream can say "unknown" while every frame in it says PQ. One short ffprobe; anything
// that goes wrong means "an ordinary film, as far as anyone knows".
function isHdr(file, { spawn, ffprobe, timeoutMs = 6000 } = {}) {
  return new Promise((resolve) => {
    if (!isLocalPath(file) || !spawn || !ffprobe) return resolve(false);
    let p, out = '', done = false;
    const finish = (v) => { if (done) return; done = true; clearTimeout(timer); resolve(v); };
    const timer = setTimeout(() => { try { p.kill('SIGKILL'); } catch (e) {} finish(false); }, timeoutMs);
    try { p = spawn(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-read_intervals', '%+#1', '-show_entries', 'frame=color_transfer', '-of', 'default=nw=1', file], { timeout: timeoutMs }); }
    catch (e) { return finish(false); }
    p.stdout.on('data', (d) => { if (out.length < 4096) out += d; });
    p.on('error', () => finish(false));
    p.on('close', (code) => finish(code === 0 && /color_transfer=(smpte2084|arib-std-b67)\b/.test(out)));
  });
}

async function grabStill(file, time, opts = {}) {
  if (!isLocalPath(file) || !Number.isFinite(time) || time < 0 || !opts.spawn || !opts.ffmpeg) return null;
  if (opts.hdr && !opts.canTonemap) return null;
  for (const hardware of [true, false]) {
    const first = await stillOnce(file, time, 5, hardware, opts);
    if (first.bytes) return first.bytes;
    if (first.tooBig) return (await stillOnce(file, time, 9, hardware, opts)).bytes; // it can be read: only too large
  }
  return null;
}

// One grab per file and spot (to the second): the offer is re-sent on every connect and after every stop.
// And one grab at a time, in the order they were asked for: a home screen with eight films used to start eight ffmpegs
// together. main.js keeps one cache for all TVs, so this is one at a time for all of them.
function createCache(max = 8, { maxStills = 24, maxStillBytes = 6 * 1024 * 1024 } = {}) {
  const m = new Map();
  // The big pictures: by the file, its size and date, and the second, so a file that was replaced gets a new one.
  const stills = new Map(); // key -> { p, bytes }
  let stillBytes = 0;
  const forgetStill = (key) => { const e = stills.get(key); if (e) { stills.delete(key); stillBytes -= e.bytes; } };
  let line = Promise.resolve();
  return {
    async still(file, time, opts) {
      if (!isLocalPath(file) || !Number.isFinite(time) || time < 0) return null;
      let st;
      try { st = await fs.promises.stat(file); } catch (e) { return null; }
      if (!st.isFile()) return null;
      const key = file + '|' + st.size + '|' + Math.floor(st.mtimeMs) + '|' + Math.floor(time);
      if (stills.has(key)) return stills.get(key).p;
      // `hdr` as the caller says, or found out here when it gives an ffprobe: in the same line, one program at a time.
      const p = line.then(async () => grabStill(file, time, { ...opts, hdr: opts && opts.hdr !== undefined ? opts.hdr : (opts && opts.ffprobe ? await isHdr(file, opts) : false) }));
      line = p.then(() => {}, () => {});
      const entry = { p, bytes: 0 };
      stills.set(key, entry);
      p.then((v) => {
        if (stills.get(key) !== entry) return;
        if (v === null) return forgetStill(key);        // a failed grab may be tried again later
        entry.bytes = v.length; stillBytes += v.length;
        while (stills.size > maxStills || stillBytes > maxStillBytes) forgetStill(stills.keys().next().value);
      });
      return p;
    },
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

module.exports = { grab, grabStill, isHdr, stillArgs, createCache, valid, MAX_BYTES, MAX_URL, STILL_MAX_BYTES };
