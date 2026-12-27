'use strict';

// Trial only. Starts the packaged app, opens a film the way Finder does, and checks that it plays and is on screen.
//   node build/intel-big-sur/smoke.js <Spritz.app> <a film of one solid green> <output folder>
// It cannot show that the app runs on macOS 11: there is no such machine in CI. Prints one line per check.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const [APP, CLIP, OUT] = process.argv.slice(2).map((p) => path.resolve(p));
const PORT = 9333, FILM = [0, 200, 0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (name, pass, detail) => { if (!pass) failed = true; console.log((pass ? 'ok    ' : 'FAIL  ') + name + '  ' + JSON.stringify(detail === undefined ? null : detail)); return pass; };
const sh = (cmd, args, opts) => spawnSync(cmd, args, { encoding: 'utf8', timeout: 60000, ...opts });
// A small copy of a picture in the log, for whoever can read the log and not the artifact.
const show = (name) => {
  const r = spawnSync(path.join(APP, 'Contents/Resources/bin/ffmpeg'), ['-v', 'error', '-i', path.join(OUT, name + '.png'), '-vf', 'scale=640:-2', '-frames:v', '1', '-q:v', '6', '-f', 'mjpeg', '-'], { maxBuffer: 1 << 24 });
  console.log(`picture ${name} ${r.stdout.toString('base64')}`);
};
const running = () => sh('pgrep', ['-f', path.join(APP, 'Contents/MacOS/Spritz')]).status === 0;

async function connect() {
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    try {
      const t = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((x) => x.type === 'page' && /index\.html/.test(x.url));
      if (!t) continue;
      const ws = new WebSocket(t.webSocketDebuggerUrl), waiting = new Map(); let n = 0;
      await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
      ws.onmessage = (m) => { const d = JSON.parse(m.data); const w = waiting.get(d.id); if (w) { waiting.delete(d.id); w(d); } };
      ws.onclose = () => { for (const w of waiting.values()) w({ error: { message: 'closed' } }); waiting.clear(); };
      return async (expression) => {
        const d = await new Promise((r) => { waiting.set(++n, r); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
        if (d.error || d.result.exceptionDetails) throw new Error(JSON.stringify(d.error || d.result.exceptionDetails).slice(0, 400));
        return d.result.result.value;
      };
    } catch (e) { /* not up yet */ }
  }
  return null;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const opened = sh('open', ['-n', '-a', APP, '--args', '--remote-debugging-port=' + PORT]);
  const evaluate = await connect();
  if (!check('the app starts and its window loads', !!evaluate, { running: running(), open: opened.stderr })) return;
  await sleep(1500);
  sh('screencapture', ['-x', path.join(OUT, 'home.png')]); show('home');
  sh('open', ['-a', APP, CLIP]);
  let stat = null, first = null;
  for (let i = 0; i < 160; i++) {
    try { stat = await evaluate('window.soda.player.stat()'); } catch (e) { stat = { error: e.message }; if (!running()) break; }
    if (stat && stat.timePos > 2) { if (first === null) first = stat.timePos; else if (stat.timePos > first + 0.5) break; }
    await sleep(250);
  }
  check('the film plays', first !== null && stat.timePos > first, stat);
  check('the app is still running', running());
  if (first !== null) {
    console.log('info  media ' + JSON.stringify(await evaluate('window.soda.player.mediaStats()')));
    const win = await evaluate('[screenX, screenY, innerWidth, innerHeight, devicePixelRatio]');
    await sleep(3500); // the controls hide themselves
    const png = path.join(OUT, 'film.png');
    const cap = sh('screencapture', ['-x', png]);
    const [x, y, w, h, dpr] = win, seen = [0.3, 0.45, 0.6].map((f) => {
      const r = spawnSync(path.join(APP, 'Contents/Resources/bin/ffmpeg'), ['-v', 'error', '-i', png, '-vf', `crop=2:2:${Math.round((x + w * 0.25) * dpr)}:${Math.round((y + h * f) * dpr)}`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
      return [...r.stdout.subarray(0, 3)];
    });
    check('the screen shows the film', seen.filter((c) => c.length === 3 && c[1] > 130 && c[0] < 90 && c[2] < 90).length >= 2, { seen, want: FILM, win, cap: cap.stderr });
    show('film');
    // The page's own view of itself, and the window as the window server has it, tell a covered film from one not drawn.
    console.log('info  page ' + JSON.stringify(await evaluate(`({ visible: document.visibilityState, focus: document.hasFocus(), body: getComputedStyle(document.body).backgroundColor, html: getComputedStyle(document.documentElement).backgroundColor, cls: document.body.className })`)));
    await evaluate('window.soda.player.pause()'); await sleep(700);
    const a = await evaluate('window.soda.player.stat()'); await sleep(700); const b = await evaluate('window.soda.player.stat()');
    check('pause holds the film', a.paused === true && Math.abs(a.timePos - b.timePos) < 0.05, { a: a.timePos, b: b.timePos });
  }
})().catch((e) => check('the check itself', false, String(e && e.stack))).then(() => {
  console.log('info  displays ' + sh('system_profiler', ['SPDisplaysDataType']).stdout.replace(/\s+/g, ' '));
  const log = path.join(process.env.HOME, 'Library/Application Support/Spritz/mpv.log');
  try { console.log('info  mpv.log ' + fs.readFileSync(log, 'utf8').slice(-1500)); } catch (e) { /* none written */ }
  const crashes = path.join(process.env.HOME, 'Library/Logs/DiagnosticReports');
  try { for (const f of fs.readdirSync(crashes).filter((n) => /^Spritz/.test(n))) { failed = true; fs.copyFileSync(path.join(crashes, f), path.join(OUT, f)); console.log('FAIL  crash report ' + f); } } catch (e) { /* none */ }
  sh('pkill', ['-f', path.join(APP, 'Contents/MacOS/Spritz')]);
  process.exit(failed ? 1 : 0);
});
