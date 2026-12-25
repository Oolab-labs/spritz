'use strict';
// Removing a folder that a program was writing into until a moment ago: a cast's segments after its
// ffmpeg was told to stop, a torrent's pieces after it was closed.
//
// macOS removes a file that is still open, so one try is all there ever was, and still is.
//
// Windows refuses (EBUSY, EPERM) for as long as any program has the file open, and ffmpeg opens its
// files in a way that does not let them be deleted meanwhile (libavutil/file_open.c: _wsopen with
// SH_DENYNO). kill() returns before Windows has closed the dead program's files, so a remove straight
// after it found them in use, failed, and a film's worth of segments stayed until Spritz was started
// again. They are free a moment later, so on Windows the remove is tried again for a short while.
// A virus scanner or the search indexer reading a new file holds it the same way.
//
// `platform` (and `fs`, `sleep`) are parameters so that the Windows rule can be tested on a Mac.

// For fs.promises.rm / fs.rm, which wait between their tries by themselves, without holding up the
// app: 100 ms, then 200, … 5.5 s in all.
function removeOptions(platform = process.platform) {
  return platform === 'win32' ? { recursive: true, force: true, maxRetries: 10, retryDelay: 100 } : { recursive: true, force: true };
}

// Nothing else runs meanwhile, so this is only for the short waits below.
function sleepSync(ms) {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
  catch (e) { for (const until = Date.now() + ms; Date.now() < until;) { /* nowhere to wait: pass the time */ } }
}

// For a remove that must be done before the next line runs: at quit, or where the folder is about to
// be used again. fs.rmSync's own maxRetries cannot do this. In the Node that Electron 45 carries
// (24.x, src/node_file.cc RmSync) the wait between its tries is `i * retryDelay / 1000`, whole seconds
// worked out from milliseconds and on Windows handed to a call that takes milliseconds: for a delay
// under a second, no wait at all (measured there: three retries at 100 ms took 1 ms). And "in use"
// reaches it as permission_denied, which is not among the failures it tries again. So the tries are
// made here: up to ten, 50 ms apart, half a second at most. Throws what the last try threw, as
// fs.rmSync does.
const SYNC_TRIES = 10, SYNC_WAIT_MS = 50;
function removeDirSync(dir, { fs = require('fs'), platform = process.platform, sleep = sleepSync } = {}) {
  for (let left = platform === 'win32' ? SYNC_TRIES : 1; ; left--) {
    try { fs.rmSync(dir, { recursive: true, force: true }); return; }
    catch (e) { if (left <= 1) throw e; }
    sleep(SYNC_WAIT_MS);
  }
}

// For a folder that is never made again (one epoch's, one set of subtitles'): removed now if it can
// be, as before; on Windows, where straight after a kill it often cannot be yet, what is left goes in
// the background instead of staying until quit. Elsewhere a failure is thrown, as fs.rmSync does.
function removeDirSoon(dir, { fs = require('fs'), platform = process.platform } = {}) {
  try { fs.rmSync(dir, { recursive: true, force: true }); }
  catch (e) {
    if (platform !== 'win32') throw e;
    fs.promises.rm(dir, removeOptions(platform)).catch(() => {});
  }
}

module.exports = { removeOptions, removeDirSync, removeDirSoon, sleepSync, SYNC_TRIES, SYNC_WAIT_MS };
