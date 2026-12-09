'use strict';

// Renders the Spritz Receiver's webOS artwork from webos-receiver/bubbles.js.
//   electron build/render-receiver-icons.js
// webOS wants: icon 80x80, largeIcon 130x130 (launcher), and a 1920x1080 splash. The drawing is the
// single master; these PNGs are generated, committed, and checked by test/receiver-art.test.js.
// Each is drawn natively at its own size and read back losslessly from the canvas.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

app.commandLine.appendSwitch('force-device-scale-factor', '1');
const BUBBLES = fs.readFileSync(path.join(__dirname, '..', 'webos-receiver', 'bubbles.js'), 'utf8');
const OUT = path.join(__dirname, '..', 'webos-receiver');

const draw = `
// Launcher icons are full-bleed squares: the launcher applies its own tile shape. They use the crisp
// bubble: the webOS 24 launcher scales them up, and the soft glass read as blurry from the sofa even at
// 2x source resolution (checked on an LG 55NANO80T6A, 2026-10-09).
function icon(s) { const c = document.createElement('canvas'); c.width = c.height = s; SpritzBubbles.mark(c.getContext('2d'), s, 0, 0, { crisp: true }); return c.toDataURL('image/png'); }
// Splash: a flat fill of the receiver page's ground (--ground in webos-receiver/index.html). webOS scales this
// image, so the mark and wordmark it used to carry read as blurry; the page now animates the mark itself
// (launch-anim.js) and the flat splash hands over to it without a jump.
function splash() {
  const c = document.createElement('canvas'); c.width = 1920; c.height = 1080; const x = c.getContext('2d');
  x.fillStyle = '#16161c'; x.fillRect(0, 0, 1920, 1080);
  return c.toDataURL('image/png');
}`;
const TARGETS = [['icon.png', 'icon(80)'], ['largeIcon.png', 'icon(130)'], ['splash.png', 'splash()']];

app.whenReady().then(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-art-'));
  const win = new BrowserWindow({ show: false, width: 64, height: 64 });
  try {
    const html = path.join(tmp, 'art.html');
    fs.writeFileSync(html, `<!doctype html><meta charset="utf-8"><script>${BUBBLES}</script><script>${draw}</script>`);
    await win.loadFile(html);
    await win.webContents.executeJavaScript('document.fonts.ready.then(() => 1)');
    for (const [file, call] of TARGETS) {
      const url = await win.webContents.executeJavaScript(call);
      fs.writeFileSync(path.join(OUT, file), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
      console.log('wrote', file);
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); app.quit(); }
}).catch((e) => { console.error(e); app.exit(1); });
