'use strict';
// build/pe.js reads Windows program files so that a Windows package can be checked without running
// anything and on any machine. These tests run it on small files written by test/helpers/pe.js, an
// independent writer; the reader was also run against the real pinned ffmpeg.exe, libmpv-2.dll and
// Electron's own files, where its answers matched `objdump -p`.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { peInfo, isPe, isWindowsDll } = require('../build/pe');
const { makePe, writePe } = require('./helpers/pe');

function tmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-pe-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('the processor a program is built for is read from its header', (t) => {
  const d = tmp(t);
  assert.strictEqual(peInfo(writePe(path.join(d, 'a.exe'))).machine, 'x64');
  assert.strictEqual(peInfo(writePe(path.join(d, 'b.exe'), { machine: 'x86' })).machine, 'x86');
  assert.strictEqual(peInfo(writePe(path.join(d, 'c.exe'), { machine: 'arm64' })).machine, 'arm64');
});

test('the DLLs a program must find before it starts, and those it loads later, are listed by name', (t) => {
  const d = tmp(t);
  const info = peInfo(writePe(path.join(d, 'ffmpeg.exe'), { imports: ['KERNEL32.dll', 'avcodec-62.dll', 'api-ms-win-crt-heap-l1-1-0.dll'], delayImports: ['node.exe', 'USER32.dll'] }));
  assert.deepStrictEqual(info.imports, ['KERNEL32.dll', 'avcodec-62.dll', 'api-ms-win-crt-heap-l1-1-0.dll']);
  assert.deepStrictEqual(info.delayImports, ['node.exe', 'USER32.dll']);
});

test('a 32-bit program has a different header layout and is read all the same', (t) => {
  const d = tmp(t);
  const info = peInfo(writePe(path.join(d, 'old.dll'), { machine: 'x86', imports: ['msvcrt.dll', 'VCRUNTIME140.dll'], delayImports: ['ole32.dll'] }));
  assert.deepStrictEqual(info, { machine: 'x86', imports: ['msvcrt.dll', 'VCRUNTIME140.dll'], delayImports: ['ole32.dll'] });
});

test('a program that imports nothing has empty lists, not an error', (t) => {
  const info = peInfo(writePe(path.join(tmp(t), 'bare.dll')));
  assert.deepStrictEqual([info.imports, info.delayImports], [[], []]);
});

test('anything that is not a Windows program is refused with a reason', (t) => {
  const d = tmp(t);
  const file = (name, bytes) => { const p = path.join(d, name); fs.writeFileSync(p, bytes); return p; };
  assert.throws(() => peInfo(file('text.exe', 'not a real binary')), /not a Windows program/);
  assert.throws(() => peInfo(file('empty.exe', '')), /not a Windows program/);
  const macho = Buffer.alloc(64); macho.writeUInt32LE(0xfeedfacf, 0);
  assert.throws(() => peInfo(file('mac.node', macho)), /does not start with MZ/);
  const noSignature = makePe(); noSignature.write('XX', 0x40, 'latin1');
  assert.throws(() => peInfo(file('nosig.exe', noSignature)), /no PE signature/);
  assert.strictEqual(isPe(path.join(d, 'text.exe')), false);
  assert.strictEqual(isPe(path.join(d, 'does-not-exist.exe')), false);
  assert.strictEqual(isPe(writePe(path.join(d, 'real.exe'))), true);
});

// The reader follows addresses that the file itself supplies. A file cut off in the middle, or one whose
// tables point nowhere, has to end in an error and not in a loop or a read of something else.
test('a damaged program ends in an error', (t) => {
  const d = tmp(t);
  const whole = makePe({ imports: ['a.dll', 'b.dll'] });
  const cut = path.join(d, 'cut.dll'); fs.writeFileSync(cut, whole.subarray(0, 0x200 + 20));
  assert.throws(() => peInfo(cut), /not a Windows program|does not end|cut short/);
  const astray = Buffer.from(whole); astray.writeUInt32LE(0x900000, 0x200 + 12);   // the first name's address, far outside
  const bad = path.join(d, 'astray.dll'); fs.writeFileSync(bad, astray);
  assert.throws(() => peInfo(bad), /points outside the file/);
});

test('Windows\' own DLLs are told from the ones a package has to carry', () => {
  for (const n of ['KERNEL32.dll', 'kernel32.dll', 'USER32.dll', 'ntdll.dll', 'msvcrt.dll', 'WS2_32.dll', 'WINSPOOL.DRV', 'bcryptprimitives.dll',
    'api-ms-win-crt-runtime-l1-1-0.dll', 'api-ms-win-core-synch-l1-2-0.dll', 'ext-ms-win-ntuser-uicontext-ext-l1-1-0.dll']) {
    assert.strictEqual(isWindowsDll(n), true, n);
  }
  // FFmpeg's own libraries, and the two runtimes a careless build leans on: present on the PC that built it.
  for (const n of ['avcodec-62.dll', 'libmpv-2.dll', 'VCRUNTIME140.dll', 'vcruntime140_1.dll', 'MSVCP140.dll', 'libgcc_s_seh-1.dll', 'libstdc++-6.dll', 'libwinpthread-1.dll', 'node.exe']) {
    assert.strictEqual(isWindowsDll(n), false, n);
  }
});

// Both are on most PCs and on none by right: graphics drivers bring the Vulkan loader, and the "N" editions
// of Windows come without Media Foundation.
test('the Vulkan loader and Media Foundation do not count as part of Windows', () => {
  for (const n of ['vulkan-1.dll', 'mfplat.dll', 'mf.dll', 'mfreadwrite.dll']) assert.strictEqual(isWindowsDll(n), false, n);
});

test('a name that only looks like an API set is not taken for one', () => {
  assert.strictEqual(isWindowsDll('api-ms-win-core-synch-l1-2-0.dll.evil.dll'), false);
  assert.strictEqual(isWindowsDll('my-api-ms-win-core.dll'), false);
});
