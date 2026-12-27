'use strict';

// The Windows icon file (.ico): how one is written (build/render-win-icon.js) and how one is read back
// (build/preflight-win.js, which refuses to package without a usable build/icon.ico). Plain Node, no
// Electron, so the unit tests can use both halves.
//
// ICONDIR (reserved 0, type 1, count), one 16-byte ICONDIRENTRY per image, then the images. A width or
// height of 256 is written as 0. Each image here is a PNG, which every Windows since Vista reads.

// Every size is drawn natively at its own pixel size; 256 is the one electron-builder and Explorer's large
// views need.
const SIZES = [16, 24, 32, 48, 64, 128, 256];
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// images: [{ size, png: Buffer }]
function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, e); header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt8(0, e + 2); header.writeUInt8(0, e + 3);
    header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(png.length, e + 8); header.writeUInt32LE(offset, e + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map((im) => im.png)]);
}

// [{ width, height, png: true|false }] for each image in an .ico, or null when the bytes are not an icon
// file whose images are all inside it.
function icoImages(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 6 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return null;
  const count = buf.readUInt16LE(4);
  if (!count || buf.length < 6 + 16 * count) return null;
  const out = [];
  for (let i = 0; i < count; i++) {
    const e = 6 + 16 * i;
    const bytes = buf.readUInt32LE(e + 8), offset = buf.readUInt32LE(e + 12);
    if (!bytes || offset + bytes > buf.length) return null;
    out.push({ width: buf[e] || 256, height: buf[e + 1] || 256, png: buf.subarray(offset, offset + 8).equals(PNG) });
  }
  return out;
}

module.exports = { ico, icoImages, SIZES };
