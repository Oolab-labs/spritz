'use strict';

// Windows only. Does a film actually show UNDER the page, in a window built the way the app builds its own?
//   electron build/win-smoke.js   → prints one JSON line {ok, checks:[…], …} and exits 1 if any check failed
//   SPRITZ_SMOKE_CLIP   a video file to play: one solid colour, at least 6 s long (see the CI job for how it is made)
//   SPRITZ_SMOKE_COLOR  that colour as "r,g,b" (default 0,200,0)
//   SPRITZ_SMOKE_OUT    folder for the report and a screenshot (optional)
//
// Why it exists. On Windows the video is a child window that mpv draws into by itself, placed under
// Chromium's own windows, and the BrowserWindow is transparent so that the page is blended over it. None of
// that can be seen by a unit test, and a build where it fails still starts, still "plays" (the clock runs)
// and shows a black or see-through window. So this reads the screen: the film's colour where the page is
// transparent, the page's colour where the page is opaque, and the blend of the two under a half-clear box.
//
// It drives the native addon directly, not main.js: it is a test of the surface, the one part of the
// Windows build that has no counterpart in the suite.
const { app, BrowserWindow, screen, desktopCapturer } = require('electron');
const fs = require('fs');
const path = require('path');

if (process.platform !== 'win32') { console.log(JSON.stringify({ ok: false, error: 'Windows only' })); process.exit(1); }

app.commandLine.appendSwitch('force-device-scale-factor', '1'); // client coordinates are then CSS pixels
app.commandLine.appendSwitch('ignore-gpu-blocklist'); // as main.js does

const CLIP = process.env.SPRITZ_SMOKE_CLIP || '';
const FILM = (process.env.SPRITZ_SMOKE_COLOR || '0,200,0').split(',').map(Number);
const OUT = process.env.SPRITZ_SMOKE_OUT || '';
const BAR = [200, 30, 30];       // an opaque strip of page along the bottom
const VEIL = [0, 0, 255];        // a half-clear box of page in the top-left corner
const W = 800, H = 450, BAR_H = 120; // small: a hosted runner's desktop is 1024x768, and a point off the screen cannot be read

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
  html, body { margin: 0; height: 100%; background: transparent; overflow: hidden; }
  #bar { position: fixed; left: 0; right: 0; bottom: 0; height: ${BAR_H}px; background: rgb(${BAR.join(',')}); }
  #veil { position: fixed; left: 0; top: 0; width: 240px; height: 140px; background: rgba(${VEIL.join(',')}, 0.5); }
</style></head><body><div id="veil"></div><div id="bar"></div></body></html>`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const near = (a, b, tol) => !!a && a.every((v, i) => Math.abs(v - b[i]) <= tol);
const report = { ok: false, checks: [], events: { fileLoaded: 0, endFile: 0, log: [] } };
const check = (name, pass, detail) => { report.checks.push({ name, pass: !!pass, detail }); return !!pass; };
const note = (key, value) => { report[key] = value; }; // a call, so the lint's read-then-write-across-await rule has nothing to say

// The same point read a few times: one read can land on a frame that is still being put up.
async function pixel(addon, x, y, want, tol) {
  let last = null;
  for (let i = 0; i < 12; i++) {
    last = addon.screenPixel(Math.round(x), Math.round(y));
    if (near(last, want, tol)) return last;
    await sleep(150);
  }
  return last;
}

async function main() {
  if (!CLIP || !fs.existsSync(CLIP)) throw new Error('SPRITZ_SMOKE_CLIP is not a file: ' + CLIP);
  const addon = require(path.join(__dirname, '..', 'native', 'mpv', 'build', 'Release', 'mpv_render.node'));

  // The window options that decide the layering, as createMainWindow() in src/main/main.js has them.
  const win = new BrowserWindow({
    x: 20, y: 20, width: W, height: H, useContentSize: true,
    transparent: true, frame: true, titleBarStyle: 'hidden', backgroundColor: '#00000000',
    show: false, title: 'Spritz smoke',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(PAGE));
  win.show();
  win.setAlwaysOnTop(true); // nothing else on the runner's desktop may cover the points that are read
  win.focus();

  addon.attachTestSurface(win.getNativeWindowHandle());
  addon.setEventListener((ev) => {
    if (ev.type === 'file-loaded') report.events.fileLoaded++;
    else if (ev.type === 'end-file') report.events.endFile++;
    else if (ev.type === 'log') report.events.log.push(String(ev.name) + ': ' + String(ev.value).trim());
  });
  note('start', addon.startPlayer());
  addon.setProperty('pause', false);
  addon.setProperty('loop-file', 'inf'); // the clip is short: keep it on screen for as long as the checks take
  const rc = addon.command('loadfile', CLIP, 'replace');
  check('loadfile is accepted', rc === 0, { rc });

  // 1. It plays: the file loads and the clock moves.
  let stat = {};
  for (let i = 0; i < 120; i++) { // up to 30 s: a hosted runner decodes and draws in software
    stat = addon.playerStat() || {};
    if (report.events.fileLoaded > 0 && stat.timePos > 1) break;
    await sleep(250);
  }
  check('the file loads and the clock passes 1 s', report.events.fileLoaded > 0 && stat.timePos > 1, { fileLoaded: report.events.fileLoaded, stat });

  // 2. The video window exists, fills the window, and is under everything else in it.
  let info = addon.surfaceInfo();
  for (let i = 0; i < 40 && !info.mpvWindow; i++) { await sleep(250); info = addon.surfaceInfo(); }
  note('surface', info);
  check('mpv made its window inside the host', info.mpvWindow === true, { mpvWindowClass: info.mpvWindowClass });
  check('the video window is a window of its own, directly behind the app window', info.hostIsBelow === true && info.hostIsChild === false && info.hostVisible === true, { hostIsBelow: info.hostIsBelow, hostIsChild: info.hostIsChild, hostVisible: info.hostVisible });
  const [cw, ch] = info.client || [0, 0];
  const r = info.mpvWindowRect || [0, 0, 0, 0];
  check('the video window covers the whole client area', r[0] === 0 && r[1] === 0 && Math.abs(r[2] - cw) <= 1 && Math.abs(r[3] - ch) <= 1, { client: info.client, mpvWindowRect: r });

  // 3. What the screen shows. Tolerances are wide: the film's colour goes through a YUV round trip and a scaler.
  const veilWant = FILM.map((v, i) => Math.round((v + VEIL[i]) / 2));
  const film = await pixel(addon, cw / 2, (ch - BAR_H) / 2, FILM, 40);
  check('the film shows where the page is transparent', near(film, FILM, 40), { read: film, want: FILM });
  const bar = await pixel(addon, cw / 2, ch - BAR_H / 2, BAR, 12);
  check('the page shows where the page is opaque', near(bar, BAR, 12), { read: bar, want: BAR });
  const veil = await pixel(addon, 120, 70, veilWant, 45);
  check('a half-clear part of the page is blended over the film', near(veil, veilWant, 45), { read: veil, want: veilWant });

  // 4. The video follows the window when it changes size. The new size is the largest that still fits the
  // screen with the window where it is, so that the points read below are on it.
  const area = screen.getPrimaryDisplay().workArea;
  const W2 = Math.min(area.width - 40, 1180), H2 = Math.min(area.height - 40, 700);
  win.setContentSize(W2, H2);
  await sleep(1200);
  info = addon.surfaceInfo();
  const [cw2, ch2] = info.client || [0, 0];
  const r2 = info.mpvWindowRect || [0, 0, 0, 0];
  check('the window took its new size', cw2 === W2 && ch2 === H2 && (W2 > W + 80 || H2 > H + 80), { client: info.client, asked: [W2, H2], workArea: area });
  check('the video window followed the new size', Math.abs(r2[2] - cw2) <= 1 && Math.abs(r2[3] - ch2) <= 1 && info.hostIsBelow === true, { client: info.client, mpvWindowRect: r2, hostIsBelow: info.hostIsBottom });
  const film2 = await pixel(addon, cw2 - 60, (ch2 - BAR_H) / 2, FILM, 40); // a point that was outside the old window
  check('the film fills the part of the window that is new', near(film2, FILM, 40), { read: film2, want: FILM });
  const bar2 = await pixel(addon, cw2 - 60, ch2 - BAR_H / 2, BAR, 12);
  check('the page is still over it there', near(bar2, BAR, 12), { read: bar2, want: BAR });

  // Another window put between the page and the film, with no word to the app's window: it would cover the film.
  const other = new BrowserWindow({ x: 60, y: 60, width: 300, height: 200, show: false, frame: false, focusable: false, backgroundColor: '#ffffff' });
  other.showInactive();
  await sleep(500);
  other.moveAbove('window:' + addon.surfaceInfo().hostHandle + ':0');
  const between = addon.surfaceInfo();
  let mended = between;
  for (let i = 0; i < 20 && !mended.hostIsBelow; i++) { await sleep(150); mended = addon.surfaceInfo(); }
  check('a window that comes between the page and the film is put behind both', between.hostIsBelow === false && mended.hostIsBelow === true && mended.hostTopmost === true,
    { between: between.hostIsBelow, after: mended.hostIsBelow, hostTopmost: mended.hostTopmost });
  other.destroy();
  win.minimize();
  await sleep(900);
  const away = addon.surfaceInfo().hostVisible;
  win.restore();
  await sleep(900);
  info = addon.surfaceInfo();
  check('the film goes with the window when it is minimized, and comes back with it', away === false && info.hostVisible === true && info.hostIsBelow === true, { minimized: away, restored: info.hostVisible, hostIsBelow: info.hostIsBelow });

  // 5. Control: pause holds the clock, a seek moves it.
  addon.setProperty('pause', true);
  await sleep(600);
  const p1 = (addon.playerStat() || {}).timePos;
  await sleep(700);
  const p2 = (addon.playerStat() || {}).timePos;
  check('pause holds the clock', (addon.playerStat() || {}).paused === true && Math.abs(p2 - p1) < 0.05, { p1, p2 });
  addon.setProperty('time-pos', 3);
  await sleep(900);
  const p3 = (addon.playerStat() || {}).timePos;
  check('a seek moves the clock', Math.abs(p3 - 3) < 0.5, { p3 });
  note('media', addon.mediaStats());

  // A picture of the whole screen, for a person to look at. Not a check: the reads above are the checks.
  try {
    const d = screen.getPrimaryDisplay();
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: d.size.width, height: d.size.height } });
    if (sources[0] && !sources[0].thumbnail.isEmpty()) {
      const shot = sources[0].thumbnail;
      if (OUT) { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, 'win-smoke-screen.png'), shot.toPNG()); }
      // Small enough to print: lets whoever reads the log see the screen without downloading anything.
      note('thumbnailJpegBase64', shot.resize({ width: 320 }).toJPEG(60).toString('base64'));
    }
  } catch (e) { note('screenshotError', e.message); }

  // 6. Teardown does not hang or crash, and can be asked twice.
  addon.detach();
  addon.detach();
  const after = addon.surfaceInfo();
  check('detach takes the surface down', after.attached === false && after.started === false, after);
  win.destroy();
}

function finish(code) {
  report.ok = report.checks.length > 0 && report.checks.every((c) => c.pass);
  const thumb = report.thumbnailJpegBase64;
  delete report.thumbnailJpegBase64;
  if (OUT) { try { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, 'win-smoke-report.json'), JSON.stringify(report, null, 2)); } catch (e) {} }
  for (const c of report.checks) console.log((c.pass ? 'ok   ' : 'FAIL ') + c.name + (c.pass ? '' : '  ' + JSON.stringify(c.detail)));
  console.log('SMOKE-REPORT ' + JSON.stringify(report));
  if (thumb) console.log('SMOKE-THUMBNAIL ' + thumb);
  app.exit(report.ok && !code ? 0 : 1);
}

const deadline = setTimeout(() => { report.error = 'timed out after 120 s'; finish(1); }, 120000);
app.whenReady().then(main).then(() => { clearTimeout(deadline); finish(0); })
  .catch((e) => { clearTimeout(deadline); report.error = String(e && e.stack || e); finish(1); });
