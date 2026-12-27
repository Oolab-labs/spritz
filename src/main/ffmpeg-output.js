'use strict';
// A path as ffmpeg's hls and segment muxers must be given it for an OUTPUT: the playlist and the
// pattern its segments are named by (-hls_segment_filename).
//
// macOS: the path as it is.
//
// Windows: with forward slashes. path.join gives only backslashes there, and the hls muxer finds
// "the folder the playlist is in" by looking for the last '/' (libavformat/hlsenc.c, hls_init:
// `p = strrchr(vs->m3u8_name, '/')`; the same in 7.1 and 8.1). With none it takes the folder to be
// the one ffmpeg was started in, and writes init.mp4 there, while the playlist in the session folder
// says #EXT-X-MAP:URI="init.mp4": the TV gets 404 for it and plays nothing. That is the app's own
// working folder, or the folder of the film that was double-clicked. With several audio tracks the
// master playlist also named its variants "stream_0\index.m3u8". Windows opens a path with either
// slash, and ffmpeg reads "C:/…" as a file, not as a protocol called C (libavformat/avio.c,
// is_dos_path), so nothing else about the path changes.
//
// What this cannot mend, on any system: a '%' in the folder's own name. Both muxers read the whole
// path as the pattern, so a temp folder under a user called "100%dave" has its "%d" replaced by the
// segment number.
//
// `platform` is a parameter so that the Windows rule can be tested on a Mac.
function ffmpegOutput(file, platform = process.platform) {
  return platform === 'win32' ? String(file).replace(/\\/g, '/') : file;
}

module.exports = { ffmpegOutput };
