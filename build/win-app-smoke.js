'use strict';

// Windows only. Starts the app itself, as a person would by opening a film with it, and checks from outside
// that the film plays in its window.
//   node build/win-app-smoke.js --exe <Spritz.exe or electron.exe> [--app <dir, when the exe is electron.exe>]
//                               --clip <a film of one solid colour> [--color r,g,b] [--out <folder>]
// Prints one line per check and exits 1 if any failed.
//
// build/win-smoke.js checks the video surface with the addon alone. This checks what is around it: the
// film arrives as a command-line argument (how Windows hands a file to a program), main.js sends it to the
// page, the page asks mpv to play it, the clock runs, the page shows its player, the screen shows the film,
// and closing the window ends the program. Nothing in the app is changed for the test: it is driven through
// Chromium's remote debugging port, and the screen is read with Windows' own tools.
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const EXE = arg('exe', ''), APP = arg('app', ''), CLIP = arg('clip', ''), OUT = arg('out', '');
const FILM = arg('color', '0,200,0').split(',').map(Number);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const near = (a, b, tol) => !!a && a.every((v, i) => Math.abs(v - b[i]) <= tol);
const report = { ok: false, checks: [] };
const check = (name, pass, detail) => { report.checks.push({ name, pass: !!pass, detail }); console.log((pass ? 'ok   ' : 'FAIL ') + name + (pass ? '' : '  ' + JSON.stringify(detail))); return !!pass; };

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

// One request at a time over the page's debugging socket.
function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  const waiting = new Map();
  let next = 0;
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(String(ev.data));
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.error) w.reject(new Error(m.error.message)); else w.resolve(m.result);
  });
  const opened = new Promise((resolve, reject) => { ws.addEventListener('open', resolve); ws.addEventListener('error', () => reject(new Error('debugging socket failed'))); });
  const send = async (method, params) => {
    await opened;
    const id = ++next;
    const answer = new Promise((resolve, reject) => waiting.set(id, { resolve, reject }));
    ws.send(JSON.stringify({ id, method, params: params || {} }));
    return answer;
  };
  // The value of an expression in the page; a promise is awaited.
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text);
    return r.result.value;
  };
  return { send, evaluate, close: () => { try { ws.close(); } catch (e) {} } };
}

// The colours at some points of the screen, and optionally the whole screen as a PNG, in one PowerShell run.
function screen(points, pngPath) {
  const script = [
    'Add-Type -AssemblyName System.Drawing',
    'Add-Type -AssemblyName System.Windows.Forms',
    '$b = [System.Windows.Forms.SystemInformation]::VirtualScreen',
    '$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height',
    '$g = [System.Drawing.Graphics]::FromImage($bmp)',
    '$g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)',
    ...points.map(([x, y]) => `$c = $bmp.GetPixel(${Math.round(x)} - $b.Left, ${Math.round(y)} - $b.Top); Write-Output ("{0},{1},{2}" -f $c.R, $c.G, $c.B)`),
    ...(pngPath ? [`$bmp.Save('${pngPath.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)`] : []),
    'Write-Output ("screen {0}x{1}" -f $b.Width, $b.Height)'
  ].join('; ');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  const lines = String(r.stdout || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return { colours: lines.filter((l) => /^\d+,\d+,\d+$/.test(l)).map((l) => l.split(',').map(Number)), size: (lines.find((l) => l.startsWith('screen ')) || '').slice(7), error: r.status === 0 ? null : String(r.stderr || r.error || '').trim().slice(0, 400) };
}

async function main() {
  if (process.platform !== 'win32') throw new Error('Windows only');
  for (const [what, p] of [['--exe', EXE], ['--clip', CLIP]]) if (!p || !fs.existsSync(p)) throw new Error(what + ' is not a file: ' + p);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-app-smoke-'));
  const port = await freePort();
  // The film first, as Explorer passes it; the switches are Chromium's and the app's own argv reader skips them.
  const args = [...(APP ? [APP] : []), CLIP, '--remote-debugging-port=' + port, '--user-data-dir=' + userData];
  const child = spawn(EXE, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: false });
  let exited = null, output = '';
  child.on('exit', (code, signal) => { exited = { code, signal }; });
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });

  let page = null;
  try {
    // 1. The window's page comes up.
    let target = null;
    for (let i = 0; i < 120 && !target && !exited; i++) {
      await sleep(500);
      try {
        const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
        target = list.find((t) => t.type === 'page' && /index\.html/.test(t.url)) || null;
      } catch (e) { /* not listening yet */ }
    }
    if (!check('the app starts and its window loads', !!target, { exited, output: output.slice(-1500) })) return;
    page = cdp(target.webSocketDebuggerUrl);

    // 2. The film given on the command line plays: mpv's clock passes 2 s and keeps moving.
    let stat = null, first = null;
    for (let i = 0; i < 160; i++) { // up to 40 s: a hosted runner decodes and draws in software
      try { stat = await page.evaluate('window.soda.player.stat()'); } catch (e) { stat = { error: e.message }; }
      if (stat && stat.timePos > 2 && stat.duration > 0) { if (first === null) first = stat.timePos; else if (stat.timePos > first + 0.3) break; }
      await sleep(250);
    }
    check('the film given on the command line plays', !!stat && stat.duration > 0 && first !== null && stat.timePos > first, { stat, first, output: output.slice(-1500) });

    // 3. The page is showing its player, for this film, on this platform.
    const dom = await page.evaluate(`(() => {
      const q = (s) => document.querySelector(s), shown = (el) => !!el && !el.classList.contains('hidden');
      return { home: shown(q('#home')), player: shown(q('#player')), title: (q('#player-title') || {}).textContent || '',
        platform: window.soda.platform, bodyClass: document.body.className, toast: (q('#toast') || {}).textContent || '',
        win: [window.screenX, window.screenY, window.innerWidth, window.innerHeight, window.devicePixelRatio] };
    })()`);
    report.page = dom;
    check('the page shows the player, not the home screen', dom.player === true && dom.home === false, dom);
    check('the page knows it is on Windows', dom.platform === 'win32', { platform: dom.platform });
    const wantTitle = path.basename(CLIP).replace(/\.[^.]+$/, '');
    check("the title is the film's name, not its whole path", dom.title === wantTitle, { title: dom.title, want: wantTitle });

    // 4. The screen shows the film inside the window. Points along a line a quarter of the way in, above
    // where the controls are; the pointer is not over the window, so the controls have hidden themselves.
    await sleep(1500);
    const [sx, sy, w, h, dpr] = dom.win;
    const pts = [0.3, 0.45, 0.6].map((f) => [(sx + w * 0.25) * dpr, (sy + h * f) * dpr]);
    const png = OUT ? path.join(OUT, 'win-app-smoke-screen.png') : null;
    if (OUT) fs.mkdirSync(OUT, { recursive: true });
    const shot = screen(pts, png);
    report.screen = { points: pts, colours: shot.colours, size: shot.size, error: shot.error };
    const hits = shot.colours.filter((c) => near(c, FILM, 45)).length;
    check('the screen shows the film in the window', hits >= 2, report.screen);

    // 5. Pause and play reach mpv through the page's own bridge.
    await page.evaluate('window.soda.player.pause()');
    await sleep(700);
    const a = await page.evaluate('window.soda.player.stat()');
    await sleep(700);
    const b = await page.evaluate('window.soda.player.stat()');
    check('pause from the page holds the film', a.paused === true && a.duration > 0 && Math.abs(b.timePos - a.timePos) < 0.05, { a, b });

    // 6. Closing the window ends the program (on Windows the app does not outlive its window).
    page.evaluate('window.soda.window.close()').catch(() => {});
    for (let i = 0; i < 40 && !exited; i++) await sleep(250);
    check('closing the window ends the program cleanly', !!exited && exited.code === 0, { exited, output: output.slice(-800) });
  } finally {
    if (page) page.close();
    if (!exited) { try { child.kill(); } catch (e) {} }
    try { fs.rmSync(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) {}
  }
}

main().catch((e) => { report.error = String(e && e.stack || e); console.log('FAIL the smoke test itself: ' + report.error); })
  .then(() => {
    report.ok = !report.error && report.checks.length > 0 && report.checks.every((c) => c.pass);
    if (OUT) { try { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, 'win-app-smoke-report.json'), JSON.stringify(report, null, 2)); } catch (e) {} }
    console.log('APP-SMOKE-REPORT ' + JSON.stringify(report));
    process.exit(report.ok ? 0 : 1);
  });
