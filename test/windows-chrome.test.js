'use strict';
// Windows draws neither a title bar nor a menu bar for Spritz's window, so the page has its own minimize, maximize and
// close there, and a button that opens the application menu. The preload carries what they ask of the main process;
// player.css draws them, and everything else that differs on Windows, under body.win, where a Mac never is.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const html = read('src/renderer/index.html'), css = read('src/renderer/player.css');

// The preload as shipped, over a stand-in for Electron.
function bridge(platform) {
  const sent = [], listening = [];
  let api = null;
  const ipcRenderer = { send: (...a) => sent.push(a), invoke: async () => undefined,
    on: (channel, h) => listening.push([channel, h]), removeListener: (channel, h) => { const i = listening.findIndex((l) => l[0] === channel && l[1] === h); if (i >= 0) listening.splice(i, 1); } };
  vm.runInNewContext(read('src/preload/preload.js'), { process: { platform }, require: () => ({ webUtils: {}, ipcRenderer, contextBridge: { exposeInMainWorld: (_name, a) => { api = a; } } }) });
  return { api, sent, listening, hear: (channel, payload) => listening.filter((l) => l[0] === channel).forEach((l) => l[1]({}, payload)) };
}

test('the preload asks main to maximize and to open the menu, on the channels main listens to', () => {
  const b = bridge('win32');
  b.api.window.toggleMaximize();
  b.api.window.showMenu(766, 32);
  assert.deepEqual(JSON.parse(JSON.stringify(b.sent)), [['window:toggleMaximize'], ['window:showMenu', { x: 766, y: 32 }]]); // as plain data: it was made in the preload's own context
  assert.equal(b.api.platform, 'win32');
  assert.equal(bridge('darwin').api.platform, 'darwin');
});

test('the preload passes on whether the window is maximized, until told to stop', () => {
  const b = bridge('win32'), heard = [];
  const stop = b.api.window.onMaximized((on) => heard.push(on));
  b.hear('window-maximized', { on: true }); b.hear('window-maximized', { on: false }); b.hear('window-maximized', undefined);
  assert.deepEqual(heard, [true, false, false], 'a yes or a no, whatever main sent');
  assert.equal(typeof stop, 'function');
  stop(); b.hear('window-maximized', { on: true });
  assert.deepEqual([heard.length, b.listening.filter((l) => l[0] === 'window-maximized').length], [3, 0], 'as the other on… methods: it returns what takes the listener away');
});

// ---- the markup ----
test('the Mac\'s three window buttons are in the markup exactly as they were, and Windows\' two come after them', () => {
  const bar = html.slice(html.indexOf('<div id="winctl">'), html.indexOf('</div>', html.indexOf('<div id="winctl">')));
  const MAC = [
    '<button class="wc wc-close" id="wc-close" title="Close" aria-label="Close"><svg viewBox="0 0 12 12"><path d="M3 3l6 6M9 3l-6 6"/></svg></button>',
    '<button class="wc wc-min" id="wc-min" title="Minimize" aria-label="Minimize"><svg viewBox="0 0 12 12"><path d="M3 6h6"/></svg></button>',
    '<button class="wc wc-full" id="wc-full" title="Fullscreen" aria-label="Fullscreen"><svg viewBox="0 0 12 12"><path d="M4 2H2v2M8 2h2v2M4 10H2V8M8 10h2V8"/></svg></button>'];
  assert.ok(bar.includes(MAC.join('\n    ')), 'close, minimize, full screen, in that order');
  const tags = bar.replace(/<!--[\s\S]*?-->/g, '').match(/<button[^>]*>/g);
  assert.equal(tags.length, 5);
  for (const tag of tags.slice(3)) {
    assert.match(tag, /class="wn"/, 'not .wc: build/check-layout.js clicks every #winctl .wc, and on the Mac these are not there to click');
    assert.match(tag, /type="button"/); assert.match(tag, /title="[^"]+"/); assert.match(tag, /aria-label="[^"]+"/);
  }
  assert.deepEqual(tags.slice(3).map((t) => /id="([^"]+)"/.exec(t)[1]), ['wc-max', 'wc-menu']);
});

// ---- the styles ----
const START = '/* ---------- Windows ----------';
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
// "a, b { … }" and "@media (…) { a { … } }" → every selector, with the at-rule it is under.
function selectors(sheet) {
  const out = [];
  (function read(text, under) {
    for (let i = 0; i < text.length;) {
      const open = text.indexOf('{', i); if (open < 0) break;
      let depth = 1, close = open + 1;
      while (depth && close < text.length) { if (text[close] === '{') depth++; else if (text[close] === '}') depth--; close++; }
      const head = text.slice(i, open).trim(), body = text.slice(open + 1, close - 1);
      if (head.startsWith('@')) read(body, head); else for (const s of head.split(',')) out.push({ selector: s.trim(), under, body });
      i = close;
    }
  })(strip(sheet), '');
  return out;
}

test('every Windows rule hangs on body.win, so none of them can change what a Mac shows', () => {
  const at = css.indexOf(START);
  assert.ok(at > 0, 'the Windows part of player.css');
  const mac = css.slice(0, at), windows = selectors(css.slice(at));
  assert.ok(windows.length > 30, 'the Windows rules were read (' + windows.length + ')');
  for (const r of windows) assert.match(r.selector, /^(html\.fullscreen )?body\.win\b/, r.selector);
  for (const r of windows) assert.ok(r.under === '' || /^@media \((max-(width|height): \d+px|forced-colors: active)\)$/.test(r.under), r.under);
  // Before it, the stylesheet is the Mac's: nothing there depends on body.win, or on the Windows buttons being shown.
  assert.doesNotMatch(strip(mac), /body\.win|\.maximized/);
  assert.deepEqual(selectors(mac).filter((r) => /\.wn\b|#wc-max|#wc-menu/.test(r.selector)).map((r) => r.selector + ' {' + r.body + '}'), ['#winctl .wn { display: none; }'],
    'the one rule about them outside: on the Mac they are not shown');
});

test('on Windows the buttons are a 46 by 32 target each, top right, in the order they are read, and close turns red', () => {
  const rule = (selector) => selectors(css.slice(css.indexOf(START))).filter((r) => r.selector === selector).map((r) => r.body).join(' ');
  assert.match(rule('body.win #winctl'), /top: 0;.*left: auto;.*right: 0;/);
  assert.match(rule('body.win #winctl button'), /width: 46px; height: 32px;/);
  assert.deepEqual(['menu', 'min', 'max', 'close'].map((n) => /order: (\d)/.exec(rule('body.win #winctl #wc-' + n))[1]), ['1', '2', '3', '4']);
  assert.match(rule('body.win #winctl #wc-full'), /display: none/, 'the Mac\'s full-screen button has no place among them');
  assert.match(rule('body.win #winctl #wc-close:hover'), /background: var\(--wc-win-close\)/);
  assert.match(css, /--wc-win-close: #c42b1c;/, 'the red Windows 11 uses');
  assert.match(rule('body.win #winctl button:focus-visible'), /outline: var\(--focus-ring\)/, 'Tab shows where it is');
  for (const n of ['menu', 'min', 'max', 'close']) assert.match(rule('body.win #winctl #wc-' + n + '::before'), /-webkit-mask: url\("data:image\/svg\+xml,/, n + ' has a glyph');
  assert.match(rule('body.win.maximized #winctl #wc-max::before'), /-webkit-mask/, 'and maximize another once the window is maximized');
});

test('Windows text is set in Segoe UI by name, before the system\'s own choice and a generic family', () => {
  const body = selectors(css.slice(css.indexOf(START))).find((r) => r.selector === 'body.win').body;
  assert.match(body, /--font-ui: "Segoe UI", system-ui, sans-serif;/);
  assert.match(css.slice(0, css.indexOf(START)), /--font-ui: -apple-system, system-ui, sans-serif;/, 'the Mac\'s, as it was');
});

test('the mark Windows shows in place of the bubbles emoji is a file beside the page', () => {
  const svg = read('src/renderer/bubbles.svg');
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.equal((svg.match(/<use /g) || []).length, 3, 'three bubbles');
  assert.doesNotMatch(svg, /<script|<foreignObject|href="http/i, 'a drawing and nothing else');
  assert.match(css, /body\.win \.logo \{[^}]*background: url\("\.\/bubbles\.svg"\)/);
  assert.match(html, /img-src 'self' data:/, 'which the page\'s own policy lets it load');
});
