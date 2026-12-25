'use strict';

// What a person on Windows sees, measured: the real page (index.html, player.css and every script, under its own
// Content Security Policy) drawn by Electron where the preload says it runs on Windows, at the window sizes
// build/check-layout.js measures the Mac's at. Unit tests cannot see layout; this can.
//   electron test/helpers/windows-layout.js   → prints JSON { problems: [...] } and exits 1 if there are any
//
// It runs on any computer: the page is told its platform, it is not taken from the host. Off Windows the host's own
// font is given Segoe UI's line heights, because its taller lines are what moves things there (the bar with
// Done / Cancel was a pixel taller than the room Tab left for it).
// The last part draws the same page for the Mac and checks that its window buttons are where they were.
const { app, BrowserWindow } = require('electron');
const path = require('path');

app.commandLine.appendSwitch('force-device-scale-factor', '1');
const INDEX = path.join(__dirname, '..', '..', 'src', 'renderer', 'index.html');
const SIZES = [[950, 560], [640, 480], [520, 400], [1440, 900], [480, 270], [400, 225]]; // the last two: smaller than the window can be made
// Segoe UI's ascent and descent (2210 and 514 of 2048 units), on whichever of these the host has.
const SEGOE_LINES = "@font-face { font-family: 'Segoe UI'; src: local('Helvetica Neue'), local('Arial'), local('Inter'), local('DejaVu Sans'), local('Liberation Sans');"
  + ' ascent-override: 107.91%; descent-override: 25.1%; line-gap-override: 0%; }';

// Runs in the page, as Windows.
const WINDOWS = `(async () => {
  const $ = (s) => document.querySelector(s), problems = [], say = (p) => problems.push(p);
  const rect = (el) => el.getBoundingClientRect(), round = (r) => [r.left, r.top, r.right, r.bottom].map(Math.round);
  const inter = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const show = (s) => $(s).classList.remove('hidden'), hide = (s) => $(s).classList.add('hidden');
  const settled = () => new Promise((r) => setTimeout(r, 30));
  const inside = (r) => r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
  if (!document.body.classList.contains('win')) return { problems: ['the page did not take itself to be on Windows'] };
  if (!/^"?Segoe UI"?,/.test(getComputedStyle(document.body).fontFamily)) say('the text is not set in Segoe UI first: ' + getComputedStyle(document.body).fontFamily);

  // The window's own buttons: top right, in the order they are read and Tab takes them, each one a named target that a click reaches.
  const bar = $('#winctl'), buttons = [...bar.querySelectorAll('button')].filter((b) => b.getClientRects().length);
  if (buttons.map((b) => b.id).join(' ') !== 'wc-menu wc-min wc-max wc-close') say('the window buttons are ' + buttons.map((b) => b.id).join(' '));
  if (buttons.some((b, i) => i && rect(b).left < rect(buttons[i - 1]).right - 0.5)) say('the window buttons are not drawn in the order Tab takes them');
  if (Math.abs(rect(bar).right - innerWidth) > 0.5 || Math.abs(rect(bar).top) > 0.5) say('the window buttons are not in the top right corner (' + round(rect(bar)) + ')');
  for (const b of buttons) {
    const r = rect(b);
    if (r.width < 40 || r.height < 28) say(b.id + ' is a small target: ' + r.width + ' by ' + r.height);
    if (!b.getAttribute('aria-label') || !b.title) say(b.id + ' has no name');
    if (getComputedStyle(b, '::before').width !== '10px') say(b.id + ' has no glyph');
    b.focus();
    if (document.activeElement !== b || getComputedStyle(b).outlineStyle === 'none') say(b.id + ' shows no focus ring');
    b.blur();
  }
  const reach = (where) => {
    for (const b of buttons) { const r = rect(b); if (document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) !== b) say(where + ': a click on ' + b.title + ' does not reach it'); }
    if (getComputedStyle(bar).opacity !== '1') say(where + ': the window buttons cannot be seen');
  };
  const clear = (where, el) => { if (el.getClientRects().length && inter(rect(el), rect(bar)) > 0) say(where + ' is under the window buttons (' + round(rect(el)) + ' and ' + round(rect(bar)) + ')'); };
  reach('home');
  const mark = await new Promise((done) => { const i = new Image(); i.onload = () => done(i.naturalWidth); i.onerror = () => done(0); i.src = './bubbles.svg'; });
  if (!mark || !/bubbles\\.svg/.test(getComputedStyle($('.logo')).backgroundImage)) say('home: the logo is not the drawn mark');
  if (Math.abs(rect($('.logo')).height - 56) > 0.5) say('home: the logo is ' + rect($('.logo')).height + 'px tall, not the 56 the emoji had');

  // A message: in the title strip beside the buttons, never under them, whole, and level with them when it is one line.
  const LONG = 'Living Room TV (2) didn\\u2019t answer on Google Cast. Try the \\u201cLiving Room TV (2)\\u201d DLNA entry instead: it plays the original file.';
  const el = $('#toast');
  const message = (where, text) => {
    toast(text, 60000, 'warning');
    const r = rect(el), t = el.lastChild;
    if (!el.getClientRects().length) { say(where + ': a message is not drawn at all'); return r; }
    if (!inside(r)) say(where + ': a message runs out of the window (' + round(r) + ')');
    if (t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1) say(where + ': the end of a message is cut off');
    clear(where + ': a message', el);
    return r;
  };
  const short = message('home', 'Paired');
  if (Math.abs((short.top + short.bottom) - (rect(bar).top + rect(bar).bottom)) > 2) say('home: a one-line message is not level with the window buttons (' + round(short) + ')');
  message('home', LONG);
  $('#torrent-notice-text').textContent = 'No peers found'; show('#torrent-notice'); clear('home: the torrent notice', $('#torrent-notice')); hide('#torrent-notice');

  // The player: what is anchored near the top, and every menu at its fullest.
  hide('#home'); show('#player'); reach('player');
  document.body.classList.add('casting'); show('#casting-overlay'); $('#casting-overlay').dataset.route = 'cast';
  $('#casting-overlay .cast-text').textContent = 'Casting to Living Room TV (2)';
  message('casting', LONG); reach('casting');
  hide('#casting-overlay'); document.body.classList.remove('casting'); toastEl.replaceChildren();
  $('#stats-panel').textContent = 'Video  hevc'; show('#stats-panel'); clear('the stats panel', $('#stats-panel')); hide('#stats-panel');
  $('#handback-text').textContent = 'Lost contact with the TV. Paused here at 1:10:10.'; show('#handback'); clear('the hand-back note', $('#handback')); hide('#handback');
  for (const menu of document.querySelectorAll('.menu')) {
    const list = menu.querySelector('.list'), before = list.innerHTML;
    list.innerHTML = '<li class="cast-dev">[LG] webOS TV NANO80T6A, a long name</li>'.repeat(40);
    menu.classList.remove('hidden'); clear('#' + menu.id + ', full', menu);
    if (rect(menu).top < 0) say('#' + menu.id + ': its top is above the window');
    menu.classList.add('hidden'); list.innerHTML = before;
  }

  // The dialogs: below the buttons, which stay in use, and Tab from the first control to the last and back keeps the
  // one with the focus in full view, clear of the bar with Done / Cancel.
  const NAME = (i) => 'A.Show.With.A.Very.Long.Name.Indeed.S01E' + String(i).padStart(2, '0') + '.The.Name.Of.The.Episode.1080p.WEB.H264-GROUP.mkv';
  const OPEN = {
    '#settings-modal': () => openSettings(), '#url-modal': () => showUrlModal(),
    '#torrent-modal': () => { torrentActive = true; emit('torrent.onMetadata', { files: Array.from({ length: 30 }, (_, i) => ({ index: i, name: NAME(i + 1), length: 1.5e9, playable: true })) }); }
  };
  for (const [id, open] of Object.entries(OPEN)) {
    const modal = $(id);
    open(); await settled();
    if (modal.classList.contains('hidden')) { say(id + ' did not open'); continue; }
    const box = modal.querySelector('.modal-box');
    clear(id, box);
    $('.controls').classList.add('idle'); reach(id); $('.controls').classList.remove('idle'); // the controls have faded: the buttons must not go with them
    const actions = box.querySelector('.modal-actions'), stops = modalFocusables(modal), hidden = new Set();
    for (const stop of [...stops, ...stops.slice().reverse()]) {
      stop.focus();
      const r = rect(stop.closest('.switch') || stop), low = actions.contains(stop) ? innerHeight : rect(actions).top;
      if (r.bottom > low + 0.5 || r.top < rect(box).top) hidden.add(stops.indexOf(stop) + 1);
    }
    if (hidden.size) say(id + ': ' + hidden.size + ' of ' + stops.length + ' controls are not in full view when Tab reaches them (' + [...hidden].slice(0, 6) + '), the bar is ' + rect(actions).height + 'px');
    for (const act of box.querySelectorAll('.modal-actions button')) if (rect(act).bottom > innerHeight) say(id + ': ' + act.textContent + ' is out of sight');
    modal.classList.add('hidden');
  }
  return { problems };
})()`;

// Runs in the page, as the Mac: its three buttons, and nothing of Windows.
const MAC = `(() => {
  const $ = (s) => document.querySelector(s), problems = [], say = (p) => problems.push(p);
  const at = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].join(' '); };
  if (document.body.classList.contains('win')) say('the Mac page took itself to be on Windows');
  const shown = [...document.querySelectorAll('#winctl button')].filter((b) => b.getClientRects().length);
  if (shown.map((b) => b.id).join(' ') !== 'wc-close wc-min wc-full') say('the Mac shows the window buttons ' + shown.map((b) => b.id).join(' '));
  if (at($('#winctl')) !== '12 10 55 13') say('the Mac window buttons moved: ' + at($('#winctl')));
  if (shown.map(at).join(', ') !== '12 10 13 13, 33 10 13 13, 54 10 13 13') say('a Mac window button moved: ' + shown.map(at).join(', '));
  const style = (s, p) => getComputedStyle($(s))[p];
  if (style('#toast', 'left') !== '76px' || style('#toast', 'right') !== '76px') say('the Mac message moved: ' + style('#toast', 'left') + ', ' + style('#toast', 'right'));
  if (style('body', 'fontFamily') !== '-apple-system, system-ui, sans-serif') say('the Mac font changed: ' + style('body', 'fontFamily'));
  if (style('.logo', 'backgroundImage') !== 'none' || style('.logo', 'fontSize') !== '56px') say('the Mac logo changed');
  if (getComputedStyle(document.body, '::after').content !== 'none') say('the Mac window has a drawn edge');
  if (!$('#cast-airplay-row') || $('#cast-airplay-row').classList.contains('hidden')) say('the Mac has no AirPlay row');
  return { problems };
})()`;

app.whenReady().then(async () => {
  const problems = [];
  const open = (platform) => {
    const win = new BrowserWindow({ show: false, width: 950, height: 560, useContentSize: true, frame: false,
      webPreferences: { preload: path.join(__dirname, 'windows-layout-preload.js'), contextIsolation: false, sandbox: false, backgroundThrottling: false,
        additionalArguments: platform ? ['--spritz-platform=' + platform] : [] } });
    // The page's own policy is in force here, so anything it refuses (an image, a style) is a problem too.
    win.webContents.on('console-message', (e) => { const m = (e && e.message) || ''; if (/Refused to|violates the following Content Security Policy/i.test(m)) problems.push((platform || 'mac') + ': ' + m.slice(0, 200)); });
    // A window that is not shown does not have the keyboard, and then nothing in it draws a focus ring. As if it had:
    try { win.webContents.debugger.attach(); win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {}); } catch (e) { /* the ring check then says so */ }
    return win;
  };
  const measure = async (win, name, sizes, code, css) => {
    for (const [w, h] of sizes) {
      win.setContentSize(w, h);
      await win.loadFile(INDEX);
      // Measure where things end up, not half way through a fade.
      await win.webContents.insertCSS('*, *::before, *::after { transition: none !important; animation: none !important; }' + css);
      await new Promise((r) => setTimeout(r, 250));
      const r = await win.webContents.executeJavaScript(code);
      for (const p of r.problems) problems.push(name + ' ' + w + '×' + h + ' — ' + p);
    }
  };
  await Promise.all([
    measure(open('win32'), 'Windows', SIZES, WINDOWS, process.platform === 'win32' ? '' : SEGOE_LINES),
    measure(open(''), 'Mac', [[950, 560]], MAC, '')
  ]);
  console.log(JSON.stringify({ problems }, null, 1));
  app.exit(problems.length ? 1 : 0);
}).catch((e) => { console.error(e); app.exit(2); });
