'use strict';

// Renders the Windows app icon (build/icon.ico) from webos-receiver/bubbles.js, the same mark as the Mac
// icon and the TV receiver.
//   electron build/render-win-icon.js
// Windows does not mask icons either, and its icons run to the edge of the square, so the tile here fills
// the whole canvas (the Mac icon sits inside Apple's margin; see render-mac-icon.js). Every size is drawn
// natively at its own pixel size: the small ones use the mark's simplified drawing rather than a scaled-down
// large one. The .ico holds each size as a PNG, which every Windows since Vista reads.
// The file is a build product, like build/Spritz.iconset: generated before packaging, not committed.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

app.commandLine.appendSwitch('force-device-scale-factor', '1');
const BUBBLES = fs.readFileSync(path.join(__dirname, '..', 'webos-receiver', 'bubbles.js'), 'utf8');
const OUT = path.join(__dirname, 'icon.ico');
const SIZES = [16, 24, 32, 48, 64, 128, 256];

const draw = `function drawIcon(s) {
  const c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d'), B = SpritzBubbles;
  x.save(); B.squircle(x, 0, 0, s); x.fillStyle = '#0c0d11'; x.fill(); x.clip(); B.mark(x, s, 0, 0); x.restore();
  return c.toDataURL('image/png');
}`;

// ICONDIR, one ICONDIRENTRY per image, then the PNGs. A width or height of 256 is written as 0.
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

if (require.main === module) {
  app.whenReady().then(async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-winicon-'));
    const win = new BrowserWindow({ show: false, width: 64, height: 64 });
    try {
      const html = path.join(tmp, 'icon.html');
      fs.writeFileSync(html, `<!doctype html><meta charset="utf-8"><script>${BUBBLES}</script><script>${draw}</script>`);
      await win.loadFile(html);
      const images = [];
      for (const size of SIZES) {
        const url = await win.webContents.executeJavaScript(`drawIcon(${size})`);
        images.push({ size, png: Buffer.from(url.slice(url.indexOf(',') + 1), 'base64') });
      }
      fs.writeFileSync(OUT, ico(images));
      console.log('wrote', path.relative(path.join(__dirname, '..'), OUT), SIZES.join(', ') + ' px');
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); app.quit(); }
  }).catch((e) => { console.error(e); app.exit(1); });
}

module.exports = { ico, SIZES };
