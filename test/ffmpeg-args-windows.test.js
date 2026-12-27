'use strict';
// What ffmpeg is told on Windows, where that has to differ from the Mac.
//
// 1. Output paths. path.join gives backslashes on Windows, and ffmpeg's hls muxer finds the playlist's
//    folder by the last '/': with none, init.mp4 was written into the app's working folder and the TV
//    got 404 for it. Playlists and segment patterns are handed over with forward slashes there.
// 2. The encoder. Windows has no VideoToolbox, so a transcode starts with the software encoder instead
//    of starting an ffmpeg that can only fail first.
// 3. The Chromecast subtitle extraction gets -flush_packets 1, because stopping ffmpeg on Windows is
//    always a hard stop and the cues were still in its buffer.
//
// The Mac's arguments are pinned here too, word for word as they were. The closures are cut out of
// lanserver.js and run with a `process` (and `path`) of the platform under test, so both platforms'
// arguments are checked on whatever machine runs this.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { EventEmitter } = require('events');
const lan = require('../src/main/lanserver');
const { planPlayback } = require('../src/main/playback-planner');
const { ffmpegOutput } = require('../src/main/ffmpeg-output');
const { epochArgs } = require('../src/main/transport-epoch');
const { segmentRunArgs, presegmentArgs, presegmentPackageArgs } = require('../src/main/vod-segment');

const source = fs.readFileSync(path.join(__dirname, '../src/main/lanserver.js'), 'utf8');
const between = (start, end) => {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a, 'source markers moved: ' + start);
  return source.slice(a, b);
};
const after = (args, flag) => args[args.indexOf(flag) + 1];

const WIN_TEMP = 'C:\\Users\\Ana María\\AppData\\Local\\Temp', MAC_TEMP = '/var/folders/zz/abc123/T';
const TOKEN = 'ab'.repeat(16);

// ---- the helper ---------------------------------------------------------------------------------------

test('ffmpegOutput: forward slashes on Windows, the path untouched elsewhere', () => {
  assert.equal(ffmpegOutput('C:\\Users\\me\\AppData\\Local\\Temp\\spritz\\hls\\4242-0a1b2c3d\\' + TOKEN + '\\stream_%v\\seg%05d.m4s', 'win32'),
    'C:/Users/me/AppData/Local/Temp/spritz/hls/4242-0a1b2c3d/' + TOKEN + '/stream_%v/seg%05d.m4s');
  assert.equal(ffmpegOutput('\\\\nas\\profiles\\me\\Temp\\spritz\\hls\\1-a\\t\\index.m3u8', 'win32'), '//nas/profiles/me/Temp/spritz/hls/1-a/t/index.m3u8', 'a temp folder on a share');
  assert.equal(ffmpegOutput('D:/already/forward/index.m3u8', 'win32'), 'D:/already/forward/index.m3u8');
  for (const platform of ['darwin', 'linux']) {
    assert.equal(ffmpegOutput('/var/folders/x/T/spritz/hls/1-a/t/seg%05d.m4s', platform), '/var/folders/x/T/spritz/hls/1-a/t/seg%05d.m4s');
    assert.equal(ffmpegOutput('/tmp/odd\\name/index.m3u8', platform), '/tmp/odd\\name/index.m3u8', 'a backslash is an ordinary character in a Mac file name');
  }
  assert.equal(ffmpegOutput('/a/b.m3u8'), ffmpegOutput('/a/b.m3u8', process.platform), 'left to itself, this machine\'s rule');
});

// ---- live HLS (serveHls), the route every MKV takes to a Spritz TV -----------------------------------

function liveHls(platform, info, opts) {
  const P = platform === 'win32' ? path.win32 : path.posix;
  const spawned = [];
  const ctx = {
    path: P, process: { platform, kill() {} }, Date, spawned,
    fs: { mkdirSync() {}, readFileSync() { throw new Error('nothing written yet'); }, writeFileSync() {}, renameSync() {} },
    spawn: (bin, args, options) => {
      const child = new EventEmitter(); child.stderr = new EventEmitter(); child.pid = 4000 + spawned.length; child.kill = () => {};
      spawned.push({ bin, args, options }); return child;
    },
    FFMPEG: 'ffmpeg', setInterval: () => 0, clearInterval() {},
    require: (m) => require(m.startsWith('./') ? path.join(__dirname, '../src/main', m) : m),
    clog() {}, whoCalled: () => 'test', onAirplayHlsGone() {}, discardDir() {},
    lanAddress: () => '192.168.1.23', newToken: () => TOKEN, ensure: (cb) => cb(),
    probeTracks: (input, cb) => { cb(info); return () => {}; },
    planPlayback, canTonemap: () => false, decide4k: lan.decide4k, capSubSources: lan.capSubSources,
    receiverInputOptions: lan.receiverInputOptions, castSeekArgs: lan.castSeekArgs, subSeekArgs: lan.subSeekArgs,
    pictureSent: lan.pictureSent, isTorrentSource: () => false, DOVI_STRIP: ['-bsf:v', 'filter_units=remove_types=62|63'],
    ffmpegOutput: (file) => ffmpegOutput(file, platform), langCode: lan.langCode,
    startHlsWatch() {}, countSegs: () => 0, safeStat: () => null,
    hlsRoot: P.join(platform === 'win32' ? WIN_TEMP : MAC_TEMP, 'spritz', 'hls', '4242-0a1b2c3d'), port: 51234,
  };
  vm.createContext(ctx);
  vm.runInContext(
    'let hlsGeneration = 0, hlsPreparation = null, hlsToken = null, hlsProc = null, hlsDir = null, hlsStartedAt = 0, hlsAnnounced = false;\n' +
    'let subProcs = [], hlsSuspended = false, hlsWatch = null, hlsWarned = false, hlsSubTasks = new Map(), receiverSubtitles = null;\n' +
    'let startSubExtract = () => {}, hlsProducer = null, hlsMasterShape = null, hlsFinish = null;\n' +
    'const registerSourceProducer = null;\n' +
    between('  function cancelHls() {', '  // Pause the AirPlay preparation') +
    between('  function serveHls(', '  // ---- Chromecast transport:') +
    '\nthis.serveHls = serveHls;', ctx);
  ctx.serveHls(platform === 'win32' ? 'C:\\Films\\Film (2019).mkv' : '/Volumes/Films/Film (2019).mkv', () => {}, opts);
  assert.equal(spawned.length, 1, 'one ffmpeg was started');
  return Array.from(spawned[0].args); // an array of this realm: the closure's own is another realm's, which deepEqual tells apart
}

const H264 = { vcodec: 'h264', width: 1920, height: 1080, hdr: false, fps: 24, dur: 5400, subs: [], audio: [{ idx: 0, lang: 'eng', name: 'ENG', codec: 'aac', channels: 2 }] };
const TWO_AUDIO = { ...H264, audio: [{ idx: 0, lang: 'eng', name: 'ENG', codec: 'aac', channels: 2 }, { idx: 1, lang: 'fre', name: 'FRE', codec: 'ac3', channels: 6 }] };
const VP9 = { ...H264, vcodec: 'vp9' };                       // cannot be copied into HLS: a transcode
const HEVC_HDR = { ...H264, vcodec: 'hevc', width: 3840, height: 2160, hdr: true };

test('live HLS on Windows: the playlist and the segment pattern are given with forward slashes', () => {
  const args = liveHls('win32', H264);
  const dir = 'C:/Users/Ana María/AppData/Local/Temp/spritz/hls/4242-0a1b2c3d/' + TOKEN;
  assert.equal(after(args, '-hls_segment_filename'), dir + '/seg%05d.m4s');
  assert.equal(args[args.length - 1], dir + '/index.m3u8', 'the playlist: ffmpeg writes init.mp4 into the folder before its last "/"');
  assert.equal(after(args, '-hls_fmp4_init_filename'), 'init.mp4');
  assert.equal(after(args, '-i'), 'C:\\Films\\Film (2019).mkv', 'an input is opened as it is: only the outputs are respelled');
  assert.ok(!args.slice(args.indexOf('-f')).some((a) => a.includes('\\')), 'no backslash is left in any output');
});

test('live HLS on Windows with several audio tracks: the per-track folders too', () => {
  const args = liveHls('win32', TWO_AUDIO);
  const dir = 'C:/Users/Ana María/AppData/Local/Temp/spritz/hls/4242-0a1b2c3d/' + TOKEN;
  assert.equal(after(args, '-hls_segment_filename'), dir + '/stream_%v/seg%05d.m4s');
  assert.equal(args[args.length - 1], dir + '/stream_%v/index.m3u8');
  assert.equal(after(args, '-master_pl_name'), 'master.m3u8');
  assert.equal(after(args, '-var_stream_map'), 'v:0,agroup:aud a:0,agroup:aud,language:eng,default:yes a:1,agroup:aud,language:fre');
});

test('live HLS on macOS: the arguments are what they were', () => {
  const dir = MAC_TEMP + '/spritz/hls/4242-0a1b2c3d/' + TOKEN;
  assert.deepEqual(liveHls('darwin', H264), ['-loglevel', 'error', '-y', '-i', '/Volumes/Films/Film (2019).mkv', '-map', '0:v:0', '-map', '0:a:0',
    '-c:v', 'copy', '-c:a:0', 'copy',
    '-hls_segment_type', 'fmp4', '-hls_time', '2', '-hls_list_size', '0', '-hls_playlist_type', 'event', '-hls_flags', 'omit_endlist', '-hls_fmp4_init_filename', 'init.mp4',
    '-f', 'hls', '-hls_segment_filename', dir + '/seg%05d.m4s', dir + '/index.m3u8']);
  const multi = liveHls('darwin', TWO_AUDIO);
  assert.deepEqual(multi.slice(multi.indexOf('-f')), ['-f', 'hls', '-master_pl_name', 'master.m3u8',
    '-hls_segment_filename', dir + '/stream_%v/seg%05d.m4s', dir + '/stream_%v/index.m3u8']);
});

test('a transcode starts with the software encoder on Windows, and with VideoToolbox on macOS as before', () => {
  const win = liveHls('win32', VP9);
  assert.deepEqual(win.slice(win.indexOf('-c:v'), win.indexOf('-c:v') + 10), ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-profile:v', 'high']);
  assert.ok(!win.some((a) => /videotoolbox|prio_speed/.test(a)), 'nothing of the Mac\'s encoder: ffmpeg on Windows refuses those arguments');
  const mac = liveHls('darwin', VP9);
  assert.deepEqual(mac.slice(mac.indexOf('-c:v'), mac.indexOf('-c:v') + 14),
    ['-c:v', 'h264_videotoolbox', '-prio_speed', '1', '-b:v', '16M', '-maxrate', '24M', '-bufsize', '32M', '-pix_fmt', 'yuv420p', '-profile:v', 'high']);
  assert.deepEqual(liveHls('linux', VP9), liveHls('darwin', VP9).map((a) => a), 'only Windows is different');
});

test('HDR kept for a TV that shows it: libx265 first on Windows, hevc_videotoolbox on macOS', () => {
  // forceTranscode is not reachable from outside; an HDR source this TV cannot take as a copy (a 1080p TV) is.
  const caps = { hevc: true, hevc4k: false, hdr10: true, maxHeight: 1080 };
  const win = liveHls('win32', HEVC_HDR, { caps });
  assert.deepEqual(win.slice(win.indexOf('-c:v'), win.indexOf('-c:v') + 6), ['-c:v', 'libx265', '-preset', 'fast', '-crf', '20']);
  assert.equal(after(win, '-tag:v'), 'hvc1');
  const mac = liveHls('darwin', HEVC_HDR, { caps });
  assert.deepEqual(mac.slice(mac.indexOf('-c:v'), mac.indexOf('-c:v') + 10), ['-c:v', 'hevc_videotoolbox', '-prio_speed', '1', '-b:v', '10M', '-maxrate', '14M', '-bufsize', '20M']);
});

test('a copy is a copy on both: Windows changes the encoder, never whether one is needed', () => {
  for (const platform of ['win32', 'darwin']) {
    const args = liveHls(platform, H264);
    assert.equal(after(args, '-c:v'), 'copy', platform);
  }
});

// ---- the Chromecast pipe (mkvArgs) -----------------------------------------------------------------

function mkvArgs(platform, ...call) {
  const ctx = { planPlayback, canTonemap: () => false, castSeekArgs: lan.castSeekArgs, HTTP_READ_TIMEOUT_US: 120000000,
    CAST_HYGIENE: lan.CAST_HYGIENE, MKV_MUXFLAGS: lan.CAST_PIPE_MUXFLAGS, MKV_CONTAINER: 'mp4', DOVI_STRIP: ['-bsf:v', 'filter_units=remove_types=62|63'] };
  if (platform) ctx.process = { platform };
  vm.createContext(ctx);
  vm.runInContext(between('  function mkvArgs(', '  // The film time at which this stream\'s clock reads zero') + '\nthis.mkvArgs = mkvArgs;', ctx);
  return Array.from(ctx.mkvArgs(...call));
}
const TAIL = ['-max_muxing_queue_size', '1024', '-map_chapters', '-1', '-map_metadata', '-1', '-a53cc', '0', '-avoid_negative_ts', 'make_zero',
  '-movflags', 'frag_keyframe+empty_moov+delay_moov+default_base_moof', '-frag_duration', '1000000', '-f', 'mp4', 'pipe:1'];
const X264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-profile:v', 'high'];
const VT = ['-c:v', 'h264_videotoolbox', '-prio_speed', '1', '-b:v', '8M', '-maxrate', '12M', '-bufsize', '16M', '-pix_fmt', 'yuv420p', '-profile:v', 'high'];

test('the Chromecast pipe on macOS: VideoToolbox first, libx264 as the retry, word for word', () => {
  const head = ['-hide_banner', '-nostdin', '-loglevel', 'warning', '-i', '/f.mkv', '-map', '0:v:0', '-map', '0:a:0?', '-sn'];
  for (const platform of ['darwin', 'linux', null]) { // null: run with no `process` at all, as other tests run it
    assert.deepEqual(mkvArgs(platform, '/f.mkv', VP9, null, 0, 0, null, false), [...head, ...VT, '-c:a', 'copy', ...TAIL], String(platform));
    assert.deepEqual(mkvArgs(platform, '/f.mkv', VP9, null, 0, 0, null, true), [...head, ...X264, '-c:a', 'copy', ...TAIL], String(platform));
  }
});

test('the Chromecast pipe on Windows: libx264 from the first try', () => {
  const head = ['-hide_banner', '-nostdin', '-loglevel', 'warning', '-i', 'C:\\Films\\f.mkv', '-map', '0:v:0', '-map', '0:a:0?', '-sn'];
  const first = mkvArgs('win32', 'C:\\Films\\f.mkv', VP9, null, 0, 0, null, false);
  assert.deepEqual(first, [...head, ...X264, '-c:a', 'copy', ...TAIL]);
  assert.deepEqual(mkvArgs('win32', 'C:\\Films\\f.mkv', VP9, null, 0, 0, null, true), first, 'and the retry is the same command');
  // A burned-in picture subtitle is always an encode.
  const burn = mkvArgs('win32', 'C:\\Films\\f.mkv', H264, null, 0, 0, 2, false);
  assert.equal(after(burn, '-filter_complex'), '[0:v:0][0:s:2]overlay[vo]');
  assert.equal(after(burn, '-c:v'), 'libx264');
  assert.equal(after(mkvArgs('darwin', '/f.mkv', H264, null, 0, 0, 2, false), '-c:v'), 'h264_videotoolbox');
  // What can be copied is copied on Windows as on the Mac.
  assert.deepEqual(mkvArgs('win32', 'C:\\Films\\f.mkv', H264, null, 0, 0, null, false), [...head, '-c:v', 'copy', '-c:a', 'copy', ...TAIL]);
});

// ---- the Chromecast subtitle extraction (runSubExtract) ---------------------------------------------

function subExtract(platform, sub) {
  const spawned = [];
  const mk = () => { const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.exitCode = null; c.kill = () => {}; return c; };
  const P = platform === 'win32' ? path.win32 : path.posix;
  const ctx = {
    mkvEntry: { token: 't', subs: [sub], subCache: {}, subActive: 's', input: platform === 'win32' ? 'C:\\Films\\f.mkv' : '/f.mkv', startSec: 0, origin: 120, subDelay: 0 },
    mkvSubProcs: [], path: P, remuxRoot: platform === 'win32' ? WIN_TEMP + '\\spritz\\remux\\1-a' : MAC_TEMP + '/spritz/remux/1-a', newToken: () => 'out', clog() {}, Date,
    fs: { mkdirSync() {}, unlinkSync() {}, readFileSync: () => '', writeFileSync() {} }, safeStat: () => null, shiftVtt() {}, subInput: (f) => ['-sub_charenc', 'WINDOWS-1252', '-i', f],
    subSeekArgs: lan.subSeekArgs, FFMPEG: 'ffmpeg', SUB_BUDGET_MS: 12000, SUB_GRACE_MS: 3000, trimToCompleteCues: (s) => s, coverageEnd: () => 0,
    spawn: (bin, args) => { spawned.push(args); return mk(); }, setTimeout: () => 0, clearTimeout() {}, serveFile() {},
  };
  if (platform) ctx.process = { platform };
  vm.createContext(ctx);
  vm.runInContext(between('  // A track cut off at its deadline', '  function serveMkvStream('), ctx);
  const req = new EventEmitter(); req.destroyed = false; req.method = 'GET';
  const res = new EventEmitter(); Object.assign(res, { writableEnded: false, writeHead() {}, end() {} });
  ctx.runSubExtract(req, res, 't', 's.vtt', () => {});
  assert.equal(spawned.length, 1);
  return Array.from(spawned[0]);
}

test('Chromecast subtitles on macOS: the extraction arguments are what they were (SIGTERM lets ffmpeg flush there)', () => {
  for (const platform of ['darwin', 'linux', null]) {
    assert.deepEqual(subExtract(platform, { name: 's', kind: 'embedded', ref: 3 }),
      ['-loglevel', 'error', '-y', '-ss', '120', '-i', '/f.mkv', '-map', '0:s:3', '-c:s', 'webvtt', '-f', 'webvtt', MAC_TEMP + '/spritz/remux/1-a/subs/out.vtt'], String(platform));
    assert.deepEqual(subExtract(platform, { name: 's', kind: 'external', ref: '/subs/f.srt' }),
      ['-loglevel', 'error', '-y', '-sub_charenc', 'WINDOWS-1252', '-i', '/subs/f.srt', '-c:s', 'webvtt', '-f', 'webvtt', MAC_TEMP + '/spritz/remux/1-a/subs/out.vtt'], String(platform));
  }
});

test('Chromecast subtitles on Windows: every cue is written out as it is made, so the deadline\'s hard stop loses none of them', () => {
  const out = WIN_TEMP + '\\spritz\\remux\\1-a\\subs\\out.vtt';
  assert.deepEqual(subExtract('win32', { name: 's', kind: 'embedded', ref: 3 }),
    ['-loglevel', 'error', '-y', '-ss', '120', '-i', 'C:\\Films\\f.mkv', '-map', '0:s:3', '-c:s', 'webvtt', '-flush_packets', '1', '-f', 'webvtt', out]);
  assert.deepEqual(subExtract('win32', { name: 's', kind: 'external', ref: 'D:\\Subs\\f.srt' }),
    ['-loglevel', 'error', '-y', '-sub_charenc', 'WINDOWS-1252', '-i', 'D:\\Subs\\f.srt', '-c:s', 'webvtt', '-flush_packets', '1', '-f', 'webvtt', out]);
});

// ---- the opt-in VOD and epoch routes: the same spelling everywhere ------------------------------------

const WIN_VOD = WIN_TEMP + '\\spritz\\vod\\4242-0a1b2c3d\\' + TOKEN, WIN_VOD_OUT = 'C:/Users/Ana María/AppData/Local/Temp/spritz/vod/4242-0a1b2c3d/' + TOKEN;

test('epochs: the playlist and segment pattern, by platform', () => {
  const win = epochArgs({ input: 'C:\\Films\\f.mkv', dir: WIN_VOD + '\\epoch-' + TOKEN + '-1', logicalStart: 300, platform: 'win32' });
  assert.equal(after(win, '-hls_segment_filename'), WIN_VOD_OUT + '/epoch-' + TOKEN + '-1/%d.ts');
  assert.equal(win[win.length - 1], WIN_VOD_OUT + '/epoch-' + TOKEN + '-1/media.m3u8');
  assert.equal(after(win, '-i'), 'C:\\Films\\f.mkv');
  const mac = epochArgs({ input: '/f.mkv', dir: '/d/epoch-2', logicalStart: 300, platform: 'darwin' });
  assert.deepEqual(mac, ['-loglevel', 'error', '-y', '-ss', '300', '-copyts', '-i', '/f.mkv', '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'copy', '-c:a', 'copy',
    '-avoid_negative_ts', 'disabled', '-muxdelay', '0', '-muxpreload', '0', '-f', 'hls', '-hls_time', '6', '-hls_playlist_type', 'event', '-hls_list_size', '0',
    '-hls_flags', 'temp_file', '-hls_segment_filename', '/d/epoch-2/%d.ts', '/d/epoch-2/media.m3u8']);
});

test('pre-segmenting, the package with split audio, and a run of segments: by platform', () => {
  const one = presegmentArgs({ input: 'C:\\Films\\f.mkv', dir: WIN_VOD, platform: 'win32' });
  assert.deepEqual(one.slice(-3), ['-hls_segment_filename', WIN_VOD_OUT + '/%d.ts', WIN_VOD_OUT + '/media.m3u8']);
  const pack = presegmentPackageArgs({ input: 'C:\\Films\\f.mkv', dir: WIN_VOD, audioTracks: [{ index: 0, lang: 'eng' }, { index: 1, lang: 'fre' }], platform: 'win32' });
  assert.deepEqual(pack.slice(-5), ['-master_pl_name', 'ff_master.m3u8', '-hls_segment_filename', WIN_VOD_OUT + '/%v_%d.ts', WIN_VOD_OUT + '/%v.m3u8']);
  const spans = [{ start: 0, duration: 6 }, { start: 6, duration: 6 }, { start: 12, duration: 6 }];
  const run = segmentRunArgs({ input: 'C:\\Films\\f.mkv', spans, fromIndex: 1, count: 2, dir: WIN_VOD, prefix: 'a1_', platform: 'win32' });
  assert.equal(run[run.length - 1], WIN_VOD_OUT + '/a1_%d.ts');

  assert.deepEqual(presegmentArgs({ input: '/f.mkv', dir: '/tmp/vod/t', platform: 'darwin' }).slice(-3), ['-hls_segment_filename', '/tmp/vod/t/%d.ts', '/tmp/vod/t/media.m3u8']);
  assert.deepEqual(presegmentPackageArgs({ input: '/f.mkv', dir: '/tmp/vod/t', audioTracks: [{ index: 0 }, { index: 1 }], platform: 'darwin' }).slice(-2), ['/tmp/vod/t/%v_%d.ts', '/tmp/vod/t/%v.m3u8']);
  assert.equal(segmentRunArgs({ input: '/f.mkv', spans, fromIndex: 0, count: 3, dir: '/tmp/vod/t', platform: 'darwin' }).at(-1), '/tmp/vod/t/%d.ts');
});

test('left to themselves, the builders spell for this machine', () => {
  const dir = path.join(path.sep === '\\' ? 'C:\\t' : '/t', 'e');
  const want = (name) => ffmpegOutput(path.join(dir, name), process.platform);
  assert.equal(epochArgs({ input: 'in', dir }).at(-1), want('media.m3u8'));
  assert.equal(presegmentArgs({ input: 'in', dir }).at(-1), want('media.m3u8'));
});
