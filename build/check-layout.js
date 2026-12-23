'use strict';

// Renders the real home screen, dialogs and menus (src/renderer/index.html + player.css, no scripts)
// at several window sizes inside Electron and measures what a person would see: overlapping blocks,
// content that cannot be reached, dialogs whose action buttons fall outside the window.
//   electron build/check-layout.js   → prints JSON {problems:[…]} and exits 1 if there are any
//
// Why it exists: rc.3 added a taller Devices block to the home screen and nothing noticed that, at the
// default window size, it was drawn on top of "Continue Watching" and that Settings' Done button fell
// off the bottom. Unit tests cannot see layout; this can.
const { app, BrowserWindow, systemPreferences } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

app.commandLine.appendSwitch('force-device-scale-factor', '1');
// Scroll bars that always show, as with a mouse plugged in: they take room and have corners. For this process only.
if (process.platform === 'darwin') systemPreferences.registerDefaults({ AppleShowScrollBars: 'Always' });
const RENDERER = path.join(__dirname, '..', 'src', 'renderer');
const SIZES = [[950, 560], [640, 480], [520, 400], [1440, 900]];
const MESSAGE_SIZES = [...SIZES, [480, 270], [400, 225]]; // the mini player too: a message is drawn over whatever is up

// Strip scripts and the CSP (a file page's 'self' does not cover its own CSS here) and point relative
// URLs at the renderer directory.
function pageHtml(scripts) {
  let h = fs.readFileSync(path.join(RENDERER, 'index.html'), 'utf8');
  if (!scripts) h = h.replace(/<script[\s\S]*?<\/script>/g, '');
  h = h.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '');
  return h.replace('<head>', '<head><base href="file://' + RENDERER + '/">');
}

// Runs inside the page. Builds the busiest realistic state, then measures it.
const MEASURE = `(() => {
  const $ = (s) => document.querySelector(s);
  const out = { problems: [] };
  const show = (el) => el && el.classList.remove('hidden');
  const hide = (el) => el && el.classList.add('hidden');
  // Busiest home: one paired (offline) TV + a TV asking to pair + a full Continue Watching row.
  show($('#home')); hide($('#player'));
  const list = $('#devices-list');
  list.innerHTML = '<div class="device-row"><div><div class="device-name">webOS TV</div><div class="device-meta">Spritz Receiver 0.3.1 · Paired • Offline · last seen Oct 2</div></div><span class="receiver-forget">Forget</span></div>';
  $('#devices-address').textContent = 'If your TV can\\u2019t find this Mac, type this address on the TV: 192.168.1.9';
  hide($('#devices-empty'));
  show($('#home-pair'));
  const row = $('#cw-row'); row.innerHTML = '';
  for (let i = 0; i < 8; i++) row.insertAdjacentHTML('beforeend', '<div class="cw-card"><div class="cw-thumb"><span class="cw-glyph">?</span><div class="cw-prog"><span style="width:40%"></span></div></div><div class="cw-name">Some.Long.Title.S01E0' + i + '.1080p.WEB.x264-GROUP</div></div>');
  show($('#continue-watching'));
  const rect = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
  const inter = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
  const blocks = ['.home-inner', '#devices', '#continue-watching'].map((s) => ({ s, el: $(s) })).filter((x) => x.el);
  for (let i = 0; i < blocks.length; i++) for (let j = i + 1; j < blocks.length; j++) {
    const area = inter(rect(blocks[i].el), rect(blocks[j].el));
    if (area > 4) out.problems.push('home: ' + blocks[i].s + ' overlaps ' + blocks[j].s + ' (' + Math.round(area) + ' px²)');
  }
  // Everything on the home screen must be reachable: either inside the window or the home screen scrolls.
  const home = $('#home'), oy = getComputedStyle(home).overflowY;
  const scrollable = (oy === 'auto' || oy === 'scroll') && home.scrollHeight >= home.clientHeight;
  const lowest = Math.max(...blocks.map((b) => rect(b.el).b));
  if (lowest > innerHeight + 1 && !scrollable) out.problems.push('home: content extends to ' + Math.round(lowest) + 'px in a ' + innerHeight + 'px window and does not scroll');
  const logoTop = rect($('.home-inner')).t;
  if (logoTop < 0 && !scrollable) out.problems.push('home: the top of the hero is cut off (' + Math.round(logoTop) + 'px)');
  hide($('#home'));
  // Dialogs: the box must fit the window (or scroll) and its action buttons must be on screen.
  for (const id of ['#settings-modal', '#url-modal']) {
    const m = $(id); if (!m) continue; show(m);
    const box = m.querySelector('.modal-box'), act = m.querySelector('.modal-actions button') || m.querySelector('button');
    const br = rect(box), ar = act && rect(act), boy = getComputedStyle(box).overflowY;
    if (br.b > innerHeight + 1 || br.t < -1) out.problems.push(id + ': dialog is ' + Math.round(br.b - br.t) + 'px tall in a ' + innerHeight + 'px window');
    if (ar && (ar.b > innerHeight + 1)) out.problems.push(id + ': its action button is below the window edge (' + Math.round(ar.b) + 'px)');
    hide(m);
  }
  // Menus: top edge on screen even when long.
  const cast = $('#menu-cast'); show($('#player')); show(cast);
  cast.innerHTML = '<div class="menu-title">Cast</div><ul class="list">' + '<li>[LG] webOS TV NANO80T6A — native 4K/HDR (best)</li>'.repeat(14) + '</ul>';
  const cr = rect(cast); if (cr.t < 0) out.problems.push('#menu-cast: top edge is above the window (' + Math.round(cr.t) + 'px)');
  return out;
})()`;

// A message, on the home screen and while casting. Its text is the longest Spritz has, with a TV's name in it twice.
const MESSAGES = `(() => {
  const $ = (s) => document.querySelector(s), problems = [];
  const rect = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
  const inter = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
  const show = (s) => $(s).classList.remove('hidden'), hide = (s) => $(s).classList.add('hidden');
  const inside = (r) => r.l >= 0 && r.t >= 0 && r.r <= innerWidth && r.b <= innerHeight;
  const LONG = 'Living Room TV (2) didn\u2019t answer on Google Cast. Try the \u201cLiving Room TV (2)\u201d DLNA entry instead: it plays the original file.';
  const el = $('#toast') || $('#torrent-status'); // written as renderer.js toast() writes it
  const say = (text) => { el.classList.remove('hidden'); el.innerHTML = '<span class="ci-slot toast-ic warning"><svg class="ci" viewBox="0 0 24 24"></svg></span><span class="toast-text"></span>'; el.lastChild.textContent = text; };
  const where = (name, text) => {
    say(text);
    if (!el.getClientRects().length) { problems.push(name + ': a message is not drawn at all'); return; }
    const r = rect(el), t = el.lastChild;
    if (!inside(r)) problems.push(name + ': a message runs out of the window (' + [r.l, r.t, r.r, r.b].map(Math.round) + ')');
    if (t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1) problems.push(name + ': the end of a message is cut off');
    for (const s of ['#winctl', '#cast-stop']) if ($(s).getClientRects().length && inter(r, rect($(s))) > 0) problems.push(name + ': a message covers ' + s + ' (' + Math.round(inter(r, rect($(s)))) + ' px²)');
    return r;
  };
  show('#home'); hide('#player');
  el.replaceChildren(); if (el.id === 'toast' && getComputedStyle(el).display === 'none') problems.push('home: VoiceOver cannot hear a message arrive: its place is not in the page while it is empty');
  if (el.id === 'toast' && el.getBoundingClientRect().height > 0) problems.push('home: something is drawn with no message up');
  say('x'.repeat(5000)); if (el.getClientRects().length && !inside(rect(el))) problems.push('home: a very long message runs out of the window');
  const short = where('home', 'Paired'), dots = rect($('#winctl'));
  if (short && Math.abs((short.t + short.b) - (dots.t + dots.b)) > 2) problems.push('home: a one-line message is not level with the window buttons (' + [short.t, short.b, dots.t, dots.b].map((v) => Math.round(v * 10) / 10) + ')');
  const long = where('home', LONG);
  $('#torrent-notice-text').textContent = 'No peers found'; show('#torrent-notice');
  if (long && innerWidth >= 640 && inter(long, rect($('#torrent-notice'))) > 0) problems.push('home: a message covers the torrent notice');
  hide('#torrent-notice'); hide('#home'); show('#player');
  document.body.classList.add('casting'); show('#casting-overlay'); $('#casting-overlay').dataset.route = 'cast';
  $('#casting-overlay .cast-text').textContent = 'Casting to Living Room TV (2)';
  where('casting', LONG);
  hide('#casting-overlay'); document.body.classList.remove('casting');
  $('#stats-panel').innerHTML = '<div>Codec</div>'; show('#stats-panel');
  if (innerWidth >= 640 && inter(rect(el), rect($('#stats-panel'))) > 0) problems.push('stats: a message covers them');
  hide('#stats-panel');
  // The hand-back note, with its longest line.
  $('#handback-text').textContent = 'Lost contact with the TV. Paused here at 1:10:10.'; show('#handback');
  const note = rect($('#handback')), text = $('#handback-text');
  if (!inside(note)) problems.push('hand-back note: runs out of the window (' + [note.l, note.t, note.r, note.b].map(Math.round) + ')');
  if (text.scrollWidth > text.clientWidth + 1 && getComputedStyle(text).display !== 'inline') problems.push('hand-back note: its text is cut off');
  if (innerWidth >= 640) { say(LONG); if (inter(rect(el), note) > 0) problems.push('hand-back note: a message covers it'); }
  return { problems };
})()`;

// The dialogs, opened by the window's own scripts (layout-preload.js).
const DIALOGS = `(async () => {
  const $ = (s) => document.querySelector(s), problems = [];
  const rect = (el) => el.getBoundingClientRect(), settled = () => new Promise((r) => setTimeout(r, 30)); // not a frame: a hidden window on GitHub's Mac draws about one a second
  const scrolls = (el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1;
  const NAME = (i) => 'A.Show.With.A.Very.Long.Name.Indeed.S01E' + String(i).padStart(2, '0') + '.The.Name.Of.The.Episode.1080p.WEB.H264-GROUP.mkv';
  const OPEN = {
    '#settings-modal': () => openSettings(), '#url-modal': () => showUrlModal(),
    '#torrent-modal': () => { torrentActive = true; emit('torrent.onMetadata', { files: Array.from({ length: 30 }, (_, i) => ({ index: i, name: NAME(i + 1), length: 1.5e9, playable: true })) }); }
  };
  for (const [id, open] of Object.entries(OPEN)) {
    const say = (what) => problems.push(id + ': ' + what), modal = $(id);
    open(); await settled();
    if (modal.classList.contains('hidden')) { say('did not open'); continue; }
    const box = modal.querySelector('.modal-box'), b = rect(box), inner = [box, ...box.querySelectorAll('*')];
    $('.controls').classList.add('idle'); // the player's controls have faded, and the window buttons with them
    for (const dot of document.querySelectorAll('#winctl .wc')) {
      const d = rect(dot), hit = document.elementFromPoint(d.left + d.width / 2, d.top + d.height / 2);
      if (!dot.contains(hit)) say('a click on ' + dot.title + ' does not reach it');
      if (getComputedStyle($('#winctl')).opacity !== '1') say(dot.title + ' cannot be seen');
    }
    $('.controls').classList.remove('idle');
    // Tab, from the first control to the last and back: the one with the focus is in full view, clear of the bar with Done / Cancel.
    const bar = box.querySelector('.modal-actions'), stops = modalFocusables(modal), hidden = new Set();
    for (const el of [...stops, ...stops.slice().reverse()]) {
      el.focus(); // scrolls at once, and rect() measures after it: waiting for a frame here took a minute on GitHub's Mac
      const r = rect(el.closest('.switch') || el), low = bar.contains(el) ? innerHeight : rect(bar).top;
      if (r.bottom > low + 0.5 || r.top < rect(box).top) hidden.add(stops.indexOf(el) + 1);
    }
    if (hidden.size) say(hidden.size + ' of ' + stops.length + ' controls are not in full view when Tab reaches them (' + [...hidden].slice(0, 6) + ')');
    box.scrollTop = 0; await settled();
    if (b.top < 28) say('its top is level with the window buttons and a message (' + Math.round(b.top) + 'px)');
    if (b.bottom > innerHeight - 8 || b.left < 8 || b.right > innerWidth - 8) say('it touches the edge of the window');
    if (b.height < innerHeight - 80 && Math.abs(b.top - (innerHeight - b.bottom)) > 2) say('not centred, with room to spare: ' + Math.round(b.top) + ' above, ' + Math.round(innerHeight - b.bottom) + ' below');
    if (inner.filter(scrolls).length > 1) say('one scroller inside another');
    if (inner.some((el) => /auto|scroll/.test(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1)) say('scrolls sideways');
    for (const act of box.querySelectorAll('.modal-actions button')) if (rect(act).bottom > innerHeight || rect(act).bottom > b.bottom) say(act.textContent + ' is out of sight');
    if (id === '#settings-modal') {
      box.style.letterSpacing = '0.15px'; // another macOS draws the letters a little wider: 1 % on GitHub's Mac
      if (innerWidth >= 950 && scrolls(box)) say('the settings do not all fit: ' + box.scrollHeight + 'px in ' + box.clientHeight + 'px');
      box.style.letterSpacing = '';
      const f = $('#set-cast-hosts'), g = document.createElement('canvas').getContext('2d'), c = getComputedStyle(f); g.font = c.font;
      const room = f.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight), need = g.measureText(f.placeholder).width;
      if (need > room) say('the example address is cut off (' + Math.round(need) + 'px in ' + Math.round(room) + 'px)');
      const names = [...box.querySelectorAll('.setting-row')].map((r) => [rect(r).top, rect(r.querySelector('.setting-name')).top, r.querySelector('.setting-name').textContent]);
      for (const [top, name, text] of names) for (const [top2, name2, text2] of names) if (Math.abs(top - top2) < 1 && name - name2 > 0.5) say(text + ' is ' + (name - name2).toFixed(1) + 'px lower than ' + text2 + ' beside it');
      const rows = [...box.querySelectorAll('.setting-row')], actions = rect(box.querySelector('.modal-actions'));
      if (rows.filter((r) => rect(r).top > actions.top - 4).length && innerWidth >= 950) say('a setting is behind Done');
    }
    if (id === '#torrent-modal') {
      const files = [...box.querySelectorAll('#torrent-file-list > li')], b1 = files[0].querySelector('button');
      if (!b1 || files.some((li) => li.querySelector('button').tabIndex < 0)) say('a file cannot be reached with Tab');
      if (/disc|decimal/.test(getComputedStyle($('#torrent-file-list')).listStyleType)) say('files have bullets');
      if (b1) { const size = rect(b1.lastElementChild), name = rect(b1.firstElementChild); if (size.left < name.right) say('a name runs into its size'); }
    }
    modal.classList.add('hidden');
  }
  return { problems };
})()`;

// The top corners of a dialog that scrolls are round on both sides: the scroll bar stays inside them.
async function corners(page) {
  const box = await page.webContents.executeJavaScript(`(async () => { torrentActive = true;
    emit('torrent.onMetadata', { files: Array.from({ length: 60 }, (_, i) => ({ index: i, name: 'Episode ' + i + '.mkv', length: 1.5e9, playable: true })) });
    await new Promise((r) => setTimeout(r, 200)); const r = document.querySelector('#torrent-modal .modal-box').getBoundingClientRect(); return [r.left, r.top, r.right, innerWidth].map(Math.round); })()`);
  const shot = await page.webContents.capturePage(), { width } = shot.getSize(), px = shot.toBitmap(), dots = width / box[3]; // 2 on a Retina screen
  const at = (x, y) => [0, 1, 2].map((c) => px[(y * dots * width + x * dots) * 4 + c]);
  const l = at(box[0] + 1, box[1] + 1), r = at(box[2] - 2, box[1] + 1);
  return l.some((v, i) => Math.abs(v - r[i]) > 12) ? ['#torrent-modal: its scroll bar sticks out of the round corner (' + l + ' on the left, ' + r + ' on the right)'] : [];
}

app.whenReady().then(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-layout-'));
  const file = path.join(tmp, 'index.html');
  fs.writeFileSync(file, pageHtml());
  const live = path.join(tmp, 'live.html'); fs.writeFileSync(live, pageHtml(true));
  const problems = [];
  const win = new BrowserWindow({ show: false, width: 950, height: 560, useContentSize: true, frame: false });
  const liveWin = new BrowserWindow({ show: false, width: 950, height: 560, useContentSize: true, frame: false,
    webPreferences: { preload: path.join(__dirname, 'layout-preload.js'), contextIsolation: false, sandbox: false, backgroundThrottling: false } });
  const run = async (page, src, sizes, measure) => {
    for (const [w, h] of sizes) {
      page.setContentSize(w, h);
      await page.loadFile(src);
      // Measure where things end up. Under Reduce Motion every change takes 0.01 ms, longer than it takes to measure it.
      await page.webContents.insertCSS('*, *::before, *::after { transition: none !important; animation: none !important; }');
      await new Promise((r) => setTimeout(r, 250));
      const r = await page.webContents.executeJavaScript(measure);
      if (measure === DIALOGS && w === 950) r.problems.push(...await corners(page));
      for (const p of r.problems) problems.push(w + '×' + h + ' — ' + p);
    }
  };
  try { // the two windows at the same time
    await Promise.all([run(win, file, SIZES, MEASURE).then(() => run(win, file, MESSAGE_SIZES, MESSAGES)), run(liveWin, live, MESSAGE_SIZES, DIALOGS)]);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  console.log(JSON.stringify({ problems }, null, 1));
  app.exit(problems.length ? 1 : 0);
}).catch((e) => { console.error(e); app.exit(2); });
