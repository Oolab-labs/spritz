'use strict';
// Where a film's credits start (2026-12-22, scope: assessment-2026-12/SCOPE-credits-button-2026-12-22.md): the end of
// the last line of dialogue, then the first cut to black after it. Worked out from the file itself; nothing leaves the Mac.
// Measured on four episodes and a film: within 5 s of the picture's own cut on those checked by eye, where a rule by time
// ("the last tenth, at most 5 minutes") was up to 75 s off. A file that gives no clear answer gives none.
const fs = require('fs');
const os = require('os');
const { execFile, spawn } = require('child_process');
const { isLocalPath } = require('./local-path');

// Decoding on the GPU where there is one: VideoToolbox on the Mac; on Windows whichever ffmpeg finds (it falls back
// to the CPU by itself when none will do).
const HWACCEL = process.platform === 'win32' ? 'auto' : 'videotoolbox';
const MIN_FILM_SEC = 300;       // shorter than this is a clip
const READ_SEC = 720;           // how much of the end is looked at: longer than nearly all credits
const TAIL_SEC = 20, GAP_SEC = 60; // a silence that can hold credits: at the very end; before a late line or a last scene
const MAX_AFTER = 15;           // lines allowed after the credits start (a translator's name, a short last scene)
const MIN_LINES = 8;            // fewer than this is not a dialogue track: signs only, or a concert
const BLACK_WITHIN_SEC = 90;    // the cut comes soon after the last line, or it is some other cut
const SAME_SEC = 1.5;
const SDH = /\bSDH\b|\bCC\b|hearing.impaired/i;

// The last silence in one track that is long enough to hold credits: { at, until } in seconds, or null. A lone late line
// leaves too little after it, so the silence before it counts instead.
function silence(lines, dur) {
  const v = lines.slice().sort((a, b) => a[0] - b[0]), ends = [];
  for (const [, end] of v) ends.push(Math.max(end, ends.length ? ends[ends.length - 1] : 0));
  let until = dur;
  for (let i = v.length - 1, after = 0; i >= 0 && after <= MAX_AFTER; i--, after++) {
    if (until - ends[i] >= (until === dur ? TAIL_SEC : GAP_SEC)) return { at: ends[i], until };
    until = Math.min(until, v[i][0]);
  }
  return null;
}

// Where the dialogue ends, from every subtitle track. What some languages add in the credits (the title translated, a
// translator's name) only ever moves a track's end later, so the earliest end two tracks share is the story's. Tracks
// for the hard of hearing add music and effects, so they count only when there is nothing else; forced ones never do.
function dialogueEnd(tracks, dur) {
  const talk = tracks.filter((t) => !t.forced && t.lines.length >= MIN_LINES), plain = talk.filter((t) => !t.sdh);
  const use = plain.length ? plain : talk, most = Math.max(0, ...use.map((t) => t.lines.length));
  const found = use.filter((t) => t.lines.length * 2 >= most).map((t) => silence(t.lines, dur)).filter(Boolean);
  const shared = found.filter((a) => found.some((b) => b !== a && Math.abs(a.at - b.at) <= SAME_SEC));
  return shared.sort((a, b) => a.at - b.at)[0] || found[0] || null;
}

// Behind everything else on the Mac: the film may be playing from this very file.
function gently(child) { try { os.setPriority(child.pid, 10); } catch (e) {} return child; }
function run(bin, args, timeout) {
  return new Promise((resolve, reject) => {
    gently(execFile(bin, args, { timeout, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024 }, (err, out) => (err ? reject(err) : resolve(out))));
  });
}

// Seconds into the file of the first cut to black in [from, from + len], or null. Stops at the first one.
function firstBlack(ffmpeg, file, from, len) {
  return new Promise((resolve) => {
    const ff = gently(spawn(ffmpeg, ['-hide_banner', '-nostats', '-nostdin', '-threads', '2', '-hwaccel', HWACCEL, '-ss', String(from), '-t', String(len), '-i', file,
      '-map', '0:v:0', '-vf', 'scale=320:-2,blackdetect=d=0.4:pic_th=0.97:pix_th=0.03', '-f', 'null', '-'], { stdio: ['ignore', 'ignore', 'pipe'] }));
    let tail = '';
    const done = (v) => { clearTimeout(timer); try { ff.kill('SIGKILL'); } catch (e) {} resolve(v); };
    const timer = setTimeout(() => done(null), 45000);
    ff.stderr.on('data', (d) => {
      tail = (tail + d).slice(-4096);
      const m = /black_start:([0-9.]+)/.exec(tail);
      if (m) done(from + Number(m[1]));
    });
    ff.on('error', () => done(null));
    ff.on('close', () => done(null));
  });
}

// { at, dur } in seconds, or null.
async function find(file, { ffmpeg, ffprobe }) {
  if (!isLocalPath(file)) return null; // a path, never something ffmpeg would open another way
  try {
    const info = JSON.parse(await run(ffprobe, ['-v', 'error', '-show_entries',
      'format=duration:stream=index,codec_type:stream_tags=title:stream_disposition=forced,hearing_impaired', '-of', 'json', file], 10000));
    const dur = Number(info.format && info.format.duration), tracks = new Map();
    if (!(dur >= MIN_FILM_SEC)) return null;
    for (const s of info.streams || []) {
      if (s.codec_type !== 'subtitle') continue;
      const title = String((s.tags && s.tags.title) || ''), d = s.disposition || {};
      tracks.set(s.index, { forced: d.forced === 1 || /\bforced\b/i.test(title), sdh: d.hearing_impaired === 1 || SDH.test(title), lines: [] });
    }
    if (!tracks.size) return null;
    // Only when each line is shown, never what it says.
    const times = await run(ffprobe, ['-v', 'error', '-select_streams', 's', '-read_intervals', Math.max(0, dur - READ_SEC) + '%',
      '-show_entries', 'packet=stream_index,pts_time,duration_time', '-of', 'csv=p=0', file], 20000);
    for (const row of times.split('\n')) {
      const [index, start, length] = row.split(',').map(Number), t = tracks.get(index);
      if (t && Number.isFinite(start)) t.lines.push([start, start + (length > 0 ? length : 0)]);
    }
    const end = dialogueEnd([...tracks.values()], dur);
    if (!end) return null;
    const at = await firstBlack(ffmpeg, file, end.at, Math.min(BLACK_WITHIN_SEC, end.until - end.at));
    return at === null ? null : { at, dur };
  } catch (e) { return null; }
}

// Is this path on one of the Mac's own drives? Reading the end of a film on a network drive would compete with playing it.
function onLocalDrive(file, mounts) {
  let best = null;
  for (const line of String(mounts).split('\n')) {
    const m = /^.*? on (\/.*) \(([^()]*)\)$/.exec(line);
    if (m && (m[1] === '/' || file === m[1] || file.startsWith(m[1] + '/')) && (!best || m[1].length > best[1].length)) best = m;
  }
  return !!best && /(^|, )local(,|$)/.test(best[2]);
}
// Windows has no mount table to read. A share (\\server\...) is a network drive by its spelling; a drive letter is
// one when `net use` lists it as mapped to a share. Anything else is this computer's own.
function onLocalDriveWindows(file, netUse) {
  if (/^\\\\/.test(file)) return false;
  const drive = /^([A-Za-z]):/.exec(file);
  if (!drive) return false;
  return !new RegExp('(^|\\s)' + drive[1] + ':\\s+\\\\\\\\', 'im').test(String(netUse || ''));
}
async function onThisMac(file) {
  if (!isLocalPath(file)) return false;
  if (process.platform === 'win32') {
    // By its full path: Windows looks for a bare name in the current folder first, which can be the film's own.
    // Listing mapped drives touches no disk, so a dropped share cannot hang it. If it cannot be asked, a
    // drive letter is taken as this computer's own.
    let mapped = '';
    try { mapped = await run(require('path').win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'net.exe'), ['use'], 3000); } catch (e) { /* no answer: see above */ }
    return onLocalDriveWindows(file, mapped);
  }
  try {
    const mounts = await run('/sbin/mount', [], 3000);
    // The path as given first: a dropped network drive must not be touched. Then where it really is, past any link.
    return onLocalDrive(file, mounts) && onLocalDrive(await fs.promises.realpath(file), mounts);
  } catch (e) { return false; }
}

// Looks at the film being watched, once, when its whole file is on this Mac: not in the first minute, when opening it is
// what matters, and one film at a time. Called with every saved place (about every 5 s), whatever is showing the film.
// fileOf(key) -> its path; null: not all here yet, ask again at the next saved place; false: never (a network drive).
function createWatcher({ known, fileOf, find: look, found, log, now = Date.now }) {
  let film = null, busy = false;
  async function lookAt(key, title) { // -> true once there is nothing more to look for
    try {
      const file = await fileOf(key);
      if (!file) return file === false;
      const from = now(), r = await look(file), took = ((now() - from) / 1000).toFixed(1) + ' s';
      if (r) found(key, r, title);
      log(r ? 'start ' + Math.round(r.dur - r.at) + ' s before the end (found in ' + took + ')' : 'no clear start (' + took + ')');
    } catch (e) { log('could not look: ' + (e && e.message)); }
    return true;
  }
  return function seen(key, dur, title) {
    if (!key || !(dur >= MIN_FILM_SEC)) return undefined;
    if (!film || film.key !== key) film = { key, since: now(), done: false };
    if (film.done || busy || now() - film.since < 60000) return undefined;
    if (known(key, dur)) { film.done = true; return undefined; }
    const f = film;
    busy = true;
    return lookAt(key, title).then((done) => { busy = false; f.done = done; });
  };
}

module.exports = { find, dialogueEnd, onLocalDrive, onLocalDriveWindows, onThisMac, createWatcher };
