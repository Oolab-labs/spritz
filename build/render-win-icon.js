'use strict';

// Renders the Windows app icon (build/icon.ico) from webos-receiver/bubbles.js, the same mark as the Mac
// icon and the TV receiver.
//   electron build/render-win-icon.js
// Windows does not mask icons either, and its icons run to the edge of the square, so the tile here fills
// the whole canvas (the Mac icon sits inside Apple's margin; see render-mac-icon.js). Every size is drawn
// natively at its own pixel size: the small ones use the mark's simplified drawing rather than a scaled-down
// large one. The .ico holds each size as a PNG (build/ico.js writes the file).
// The file is a build product, like build/Spritz.iconset: generated before packaging, not committed.
//
// Like render-mac-icon.js this runs as soon as Electron loads it. It must not wait for
// `require.main === module`: for a script that Electron starts, require.main is Electron's own module, so
// that test is never true, nothing is drawn, and Electron sits there with no window until something kills it.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ico, SIZES } = require('./ico');

app.commandLine.appendSwitch('force-device-scale-factor', '1');
const BUBBLES = fs.readFileSync(path.join(__dirname, '..', 'webos-receiver', 'bubbles.js'), 'utf8');
const OUT = path.join(__dirname, 'icon.ico');

const draw = `function drawIcon(s) {
  const c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d'), B = SpritzBubbles;
  x.save(); B.squircle(x, 0, 0, s); x.fillStyle = '#0c0d11'; x.fill(); x.clip(); B.mark(x, s, 0, 0); x.restore();
  return c.toDataURL('image/png');
}`;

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
