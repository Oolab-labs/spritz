'use strict';
const fs = require('fs');

// A small Windows program file (PE) for tests: real headers, one section, and the import tables asked for.
// Nothing in it can run. It is written by hand here, independently of build/pe.js, which reads it.
//
//   makePe({ machine: 'x64', imports: ['KERNEL32.dll'], delayImports: ['node.exe'], tail: Buffer })
//   machine  'x64' (the default), 'x86' (a 32-bit file, with the 32-bit header layout) or 'arm64'
//   tail     bytes appended after the image: where a test puts the strings a check looks for
const MACHINE = { x64: 0x8664, x86: 0x014c, arm64: 0xaa64 };
const SECTION_RVA = 0x1000, SECTION_AT = 0x200;

function makePe({ machine = 'x64', imports = [], delayImports = [], tail = null } = {}) {
  const wide = machine !== 'x86';
  const optionalSize = wide ? 240 : 224;
  const imageBase = wide ? 0x140000000 : 0x400000;

  // The section: the import rows (20 bytes each, then a row of zeros), the delay-load rows (32 bytes each,
  // then zeros), then the names both tables point at.
  const importRows = (imports.length + 1) * 20;
  const delayRows = delayImports.length ? (delayImports.length + 1) * 32 : 0;
  const strings = [];
  let cursor = importRows + delayRows;
  const place = (name) => { const at = cursor; const b = Buffer.from(name + '\0', 'latin1'); strings.push(b); cursor += b.length; return SECTION_RVA + at; };
  const importNames = imports.map(place), delayNames = delayImports.map(place);
  const body = Buffer.alloc(Math.ceil(cursor / 0x200) * 0x200 || 0x200);
  importNames.forEach((rva, i) => body.writeUInt32LE(rva, i * 20 + 12));
  delayNames.forEach((rva, i) => { body.writeUInt32LE(1, importRows + i * 32); body.writeUInt32LE(rva, importRows + i * 32 + 4); });
  Buffer.concat(strings).copy(body, importRows + delayRows);

  const head = Buffer.alloc(SECTION_AT);
  head.write('MZ', 0, 'latin1');
  head.writeUInt32LE(0x40, 0x3c);
  head.write('PE\0\0', 0x40, 'latin1');
  head.writeUInt16LE(MACHINE[machine], 0x44);
  head.writeUInt16LE(1, 0x46);                       // one section
  head.writeUInt16LE(optionalSize, 0x54);
  head.writeUInt16LE(0x2022, 0x56);                  // executable, DLL
  const opt = 0x58;
  head.writeUInt16LE(wide ? 0x20b : 0x10b, opt);
  if (wide) head.writeBigUInt64LE(BigInt(imageBase), opt + 24); else head.writeUInt32LE(imageBase, opt + 28);
  head.writeUInt32LE(0x1000, opt + 32);              // section alignment
  head.writeUInt32LE(0x200, opt + 36);               // file alignment
  head.writeUInt32LE(SECTION_RVA + body.length, opt + 56);
  head.writeUInt32LE(SECTION_AT, opt + 60);
  const dirs = opt + (wide ? 112 : 96);
  head.writeUInt32LE(16, dirs - 4);
  head.writeUInt32LE(SECTION_RVA, dirs + 1 * 8); head.writeUInt32LE(importRows, dirs + 1 * 8 + 4);
  if (delayRows) { head.writeUInt32LE(SECTION_RVA + importRows, dirs + 13 * 8); head.writeUInt32LE(delayRows, dirs + 13 * 8 + 4); }
  const section = opt + optionalSize;
  head.write('.rdata', section, 'latin1');
  head.writeUInt32LE(body.length, section + 8);
  head.writeUInt32LE(SECTION_RVA, section + 12);
  head.writeUInt32LE(body.length, section + 16);
  head.writeUInt32LE(SECTION_AT, section + 20);

  return Buffer.concat(tail ? [head, body, tail] : [head, body]);
}

function writePe(file, options) { fs.writeFileSync(file, makePe(options)); return file; }

module.exports = { makePe, writePe };
