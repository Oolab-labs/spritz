'use strict';
// How ffmpeg is given a subtitle file that is not part of the film: its encoding, and the file to read.
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');

// Sniff a subtitle file's text encoding so ffmpeg can decode it to clean UTF-8 WebVTT instead of
// mojibake (no charset-detector dependency in the app). BOM first, then a UTF-8 validity scan, then
// fall back to Windows-1252 (the overwhelmingly common legacy encoding for Western .srt files).
function sniffCharenc(buf) {
  if (buf.length >= 3 && buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF) return 'UTF-8';
  let i = 0;
  while (i < buf.length) {
    const b = buf[i];
    if (b < 0x80) { i++; continue; }
    let n; // length of this UTF-8 sequence
    if ((b & 0xE0) === 0xC0) n = 1; else if ((b & 0xF0) === 0xE0) n = 2; else if ((b & 0xF8) === 0xF0) n = 3; else return 'WINDOWS-1252';
    for (let k = 1; k <= n; k++) { if (i + k >= buf.length || (buf[i + k] & 0xC0) !== 0x80) return 'WINDOWS-1252'; }
    i += n + 1;
  }
  return 'UTF-8';
}

// UTF-16 (what Windows Notepad called "Unicode"), by its mark. Named to ffmpeg it is decoded twice; left to ffmpeg, a
// line that starts with a letter outside ASCII loses part of that letter and is dropped. So ffmpeg gets a UTF-8 copy.
function utf16Text(buf) {
  if (buf.length < 2) return null;
  if (buf[0] === 0xFF && buf[1] === 0xFE) return buf.toString('utf16le', 2);
  if (buf[0] === 0xFE && buf[1] === 0xFF) return Buffer.from(buf.subarray(0, buf.length & ~1)).swap16().toString('utf16le', 2);
  return null;
}
let copies = null; // the folder the copies are in, for as long as Spritz runs
function utf8Copy(filePath, text) {
  if (!copies || !fs.existsSync(copies)) {
    copies = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-subs-'));
    const dir = copies; process.once('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {} });
  }
  const copy = path.join(copies, crypto.createHash('sha1').update(filePath + '\0' + text).digest('hex') + path.extname(filePath));
  if (!fs.existsSync(copy)) { fs.writeFileSync(copy + '.part', text); fs.renameSync(copy + '.part', copy); }
  return copy;
}

// ffmpeg's arguments for reading it. A file that cannot be read is left for ffmpeg to report.
function subInput(filePath) {
  try {
    const buf = fs.readFileSync(filePath), text = utf16Text(buf);
    return ['-sub_charenc', text === null ? sniffCharenc(buf) : 'UTF-8', '-i', text === null ? filePath : utf8Copy(filePath, text)];
  } catch (e) { return ['-sub_charenc', 'UTF-8', '-i', filePath]; }
}

// The file to hand to a TV that reads subtitles by itself (DLNA): the file, or its UTF-8 copy when it is UTF-16.
function utf8Path(filePath) {
  try { const text = utf16Text(fs.readFileSync(filePath)); return text === null ? filePath : utf8Copy(filePath, text); } catch (e) { return filePath; }
}

module.exports = { subInput, utf8Path };
