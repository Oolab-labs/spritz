'use strict';

// What a Windows program file says about itself: the processor it was built for, and the DLLs Windows must
// find before it will start it. `.exe`, `.dll` and `.node` are all the same format (PE).
//
// Read straight from the file, with no tool and no dependency, so the Windows package can be checked on any
// machine: the unit suite builds small PE files and runs these functions on a Mac, and the package check
// runs them on the build machine without needing dumpbin or a Visual Studio prompt. Nothing is executed.
//
// The layout (Microsoft's "PE Format"): 'MZ', a pointer at 0x3C to 'PE\0\0', a 20-byte file header with the
// machine type, an "optional" header whose data directories name the import tables, then the section
// table that says where each address in the loaded image sits in the file.

const fs = require('fs');

const MACHINES = { 0x8664: 'x64', 0x014c: 'x86', 0xaa64: 'arm64' };
const IMPORT_DIRECTORY = 1;
const DELAY_IMPORT_DIRECTORY = 13;
// No real file comes near these. They stop a damaged or hostile file from sending the reader round for ever.
const MAX_SECTIONS = 96, MAX_IMPORTS = 4096, MAX_NAME = 260;

function readAt(fd, position, length) {
  const buf = Buffer.alloc(length);
  let got = 0;
  while (got < length) {
    const n = fs.readSync(fd, buf, got, length - got, position + got);
    if (n <= 0) break;
    got += n;
  }
  return buf.subarray(0, got);
}

function need(buf, length, what) {
  if (buf.length < length) throw new Error('not a Windows program file (' + what + ' is cut short)');
  return buf;
}

// { machine: 'x64' | 'x86' | 'arm64' | '0x…', imports: [names], delayImports: [names] }
// `imports` are loaded before the program starts: one that cannot be found stops it from starting at all.
// `delayImports` are loaded the first time something in them is called.
// Throws when the file is not a PE file or its headers do not hold together.
function peInfo(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const dos = need(readAt(fd, 0, 64), 64, 'the DOS header');
    if (dos.readUInt16LE(0) !== 0x5a4d) throw new Error('not a Windows program file (it does not start with MZ)');
    const at = dos.readUInt32LE(0x3c);
    const head = need(readAt(fd, at, 24), 24, 'the PE header');
    if (head.readUInt32LE(0) !== 0x00004550) throw new Error('not a Windows program file (no PE signature)');
    const machineCode = head.readUInt16LE(4);
    const sectionCount = head.readUInt16LE(6);
    const optionalSize = head.readUInt16LE(20);
    if (sectionCount > MAX_SECTIONS) throw new Error('not a Windows program file (' + sectionCount + ' sections)');

    const optional = need(readAt(fd, at + 24, optionalSize), 2, 'the optional header');
    const magic = optional.readUInt16LE(0);
    if (magic !== 0x10b && magic !== 0x20b) throw new Error('not a Windows program file (optional header 0x' + magic.toString(16) + ')');
    const wide = magic === 0x20b;                    // PE32+: 64-bit addresses
    const dirCountAt = wide ? 108 : 92;
    const dirsAt = dirCountAt + 4;
    need(optional, dirsAt, 'the optional header');
    const imageBase = wide ? Number(optional.readBigUInt64LE(24)) : optional.readUInt32LE(28);
    const dirCount = optional.readUInt32LE(dirCountAt);
    const directory = (index) => {
      const p = dirsAt + index * 8;
      if (index >= dirCount || p + 8 > optional.length) return 0;
      return optional.readUInt32LE(p);              // its address in the loaded image; 0 when there is none
    };

    const table = need(readAt(fd, at + 24 + optionalSize, sectionCount * 40), sectionCount * 40, 'the section table');
    const sections = [];
    for (let i = 0; i < sectionCount; i++) {
      const s = i * 40;
      sections.push({ size: Math.max(table.readUInt32LE(s + 8), table.readUInt32LE(s + 16)), address: table.readUInt32LE(s + 12), offset: table.readUInt32LE(s + 20) });
    }
    // An address in the loaded image → where that byte is in the file.
    const fileOffset = (rva) => {
      for (const s of sections) if (rva >= s.address && rva < s.address + s.size) return rva - s.address + s.offset;
      throw new Error('its import table points outside the file (address 0x' + rva.toString(16) + ')');
    };
    const nameAt = (rva) => {
      const raw = readAt(fd, fileOffset(rva), MAX_NAME);
      const end = raw.indexOf(0);
      if (end <= 0) throw new Error('its import table holds a name that does not end');
      return raw.subarray(0, end).toString('latin1');
    };
    // Both tables are rows of fixed size that end with a row of zeros; the DLL's name is one field of a row.
    const names = (index, rowSize, nameField, nameIsAddress) => {
      const start = directory(index);
      if (!start) return [];
      const out = [];
      for (let i = 0, p = fileOffset(start); ; i++, p += rowSize) {
        if (i >= MAX_IMPORTS) throw new Error('its import table does not end');
        const row = need(readAt(fd, p, rowSize), rowSize, 'its import table');
        if (row.every((b) => b === 0)) break;
        const field = row.readUInt32LE(nameField);
        if (!field) break;
        out.push(nameAt(nameIsAddress && nameIsAddress(row) ? field - imageBase : field));
      }
      return out;
    };

    return {
      machine: MACHINES[machineCode] || '0x' + machineCode.toString(16),
      imports: names(IMPORT_DIRECTORY, 20, 12),
      // A delay-load table written by a compiler older than Visual C++ 7 holds full addresses rather than
      // offsets from the image base; bit 0 of its first field says which.
      delayImports: names(DELAY_IMPORT_DIRECTORY, 32, 4, (row) => (row.readUInt32LE(0) & 1) === 0)
    };
  } finally { fs.closeSync(fd); }
}

// The same question with a yes-or-no answer, for telling a Windows program from anything else in a folder.
function isPe(file) {
  try { peInfo(file); return true; } catch (e) { return false; }
}

// DLLs that are part of Windows 10 and 11 themselves (64-bit), by name, lower case. A program may import
// these and nothing has to ship with it.
//
// A list, and not "is it in C:\Windows\System32 here": the build machine has Visual Studio and its runtime
// installed, so every DLL a careless build depends on is in its System32, exactly as every Homebrew library
// is on the Mac that built the Mac app. The Visual C++ runtime (vcruntime140.dll, msvcp140.dll, …) and the
// MinGW runtime (libgcc_s_seh-1.dll, libstdc++-6.dll, libwinpthread-1.dll) are deliberately absent: they are
// on most PCs because some other program put them there, and on a fresh Windows they are not.
//
// So is vulkan-1.dll, which graphics drivers install and Windows itself does not have, and so are the Media
// Foundation DLLs (mf.dll, mfplat.dll, mfreadwrite.dll), which the "N" editions of Windows leave out.
//
// When a new build of ffmpeg or libmpv imports a Windows DLL that is not here, the package check stops and
// names it; add it once it is confirmed to ship with every edition of Windows 10 and 11.
const WINDOWS_DLLS = new Set([
  'advapi32', 'avicap32', 'avifil32', 'avrt', 'bcrypt', 'bcryptprimitives', 'cfgmgr32', 'combase', 'comctl32',
  'comdlg32', 'crypt32', 'cryptbase', 'cryptui', 'd2d1', 'd3d9', 'd3d10', 'd3d11', 'd3d12', 'd3dcompiler_47',
  'dbghelp', 'dcomp', 'dhcpcsvc', 'dnsapi', 'dsound', 'dwmapi', 'dwrite', 'dxgi', 'dxva2', 'gdi32', 'gdiplus',
  'glu32', 'hid', 'imm32', 'iphlpapi', 'kernel32', 'kernelbase', 'ksuser', 'mmdevapi', 'mpr', 'msacm32',
  'msimg32', 'msvcrt', 'msvfw32', 'mswsock', 'ncrypt', 'netapi32', 'normaliz', 'ntdll', 'ole32', 'oleacc',
  'oleaut32', 'opengl32', 'pdh', 'powrprof', 'propsys', 'psapi', 'rpcrt4', 'sechost', 'secur32', 'setupapi',
  'shcore', 'shell32', 'shlwapi', 'sspicli', 'tbs', 'ucrtbase', 'uiautomationcore', 'urlmon', 'user32',
  'userenv', 'usp10', 'uxtheme', 'version', 'wevtapi', 'winhttp', 'wininet', 'winmm', 'winspool.drv',
  'wintrust', 'winusb', 'wldap32', 'ws2_32', 'wsock32', 'wtsapi32', 'xinput1_4'
].map((n) => (n.includes('.') ? n : n + '.dll')));

function isWindowsDll(name) {
  const n = String(name).toLowerCase();
  // "API sets" (api-ms-win-core-synch-l1-2-0.dll and the like) are names Windows maps onto its own DLLs.
  return WINDOWS_DLLS.has(n) || /^(api|ext)-ms-win-[a-z0-9-]+\.dll$/.test(n);
}

module.exports = { peInfo, isPe, isWindowsDll, WINDOWS_DLLS };
