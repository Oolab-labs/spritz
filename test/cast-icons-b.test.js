'use strict';
// Direction B cast icons ("device + badge", approved 2026-12): one device frame with an open corner and an 8x8
// badge for the route or state. Every cast route row has an icon and they line up; the overlay shows the route's
// own glyph per state; no icon is blue or glows; the toolbar Cast button stays visible while casting.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '../src/renderer');
const source = fs.readFileSync(path.join(dir, 'renderer.js'), 'utf8');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(dir, 'player.css'), 'utf8');
const icons = require('../src/renderer/cast-icons');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };
const FRAME = 'M11.5 18H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5.5';
const cssRule = (sel) => { const i = css.indexOf(sel + ' {'); assert.ok(i >= 0, sel); return css.slice(i, css.indexOf('}', i)); };

test('every icon is currentColor line art on the 24 grid: no hard-coded colour, no glow, no SMIL motion', () => {
  for (const name of icons.NAMES) {
    const s = icons.svg(name);
    assert.match(s, /^<svg [^>]*viewBox="0 0 24 24"[^>]*stroke="currentColor"/, name);
    assert.doesNotMatch(s, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|\bblue\b|accent/i, name + ' has a hard-coded colour');
    assert.doesNotMatch(s, /filter|drop-shadow/, name + ' glows');
    assert.doesNotMatch(s, /<animate/, name + ' animates with SMIL, which Reduce Motion cannot stop');
    for (const m of s.matchAll(/(?:fill|stroke)="([^"]+)"/g)) assert.ok(['none', 'currentColor'].includes(m[1]), name + ': ' + m[1]);
  }
});

test('every device icon shares the one frame, so nothing jumps between routes and states', () => {
  const devices = icons.NAMES.filter((n) => /^(airplay|cast|dlna|receiver|device-)/.test(n));
  assert.ok(devices.length >= 16);
  for (const n of devices) assert.ok(icons.svg(n).includes(`d="${FRAME}"`), n);
  for (const r of icons.ROUTES) assert.ok(icons.overlayGlyph(r).includes(`d="${FRAME}"`), 'overlay ' + r);
});

test('stroke 1.5 in the bar and menu, 1 on the large overlay glyph', () => {
  assert.match(icons.toolbarState({}).svg, /stroke-width="1.5"/);
  assert.match(icons.rowIcon('dlna'), /stroke-width="1.5"/);
  for (const r of icons.ROUTES) assert.match(icons.overlayGlyph(r), /stroke-width="1"/);
});

test('states: casting lights the screen at 28%, offline dashes the frame, a failed route strikes its badge', () => {
  assert.match(icons.toolbarState({ engine: 'dlna' }).svg, /opacity="\.28"/);
  assert.doesNotMatch(icons.toolbarState({}).svg, /opacity="\.28"/);
  assert.match(icons.rowIcon('receiver', 'offline'), /stroke-dasharray/);
  assert.match(icons.rowIcon('chromecast', 'failed'), /ci-strike/);
  assert.doesNotMatch(icons.rowIcon('chromecast'), /ci-strike/);
});

test('each route has its own badge (DLNA and Spritz Receiver no longer share one)', () => {
  const all = icons.ROUTES.map((r) => icons.rowIcon(r));
  assert.equal(new Set(all).size, 4);
  assert.equal(icons.rowIcon('chromecast'), icons.rowIcon('cast'));
});

function element(tag) {
  const cls = new Set();
  const el = {
    tagName: String(tag || 'div').toUpperCase(), children: [], title: '', textContent: '', innerHTML: '', open: false, parent: null, style: {}, dataset: {},
    get className() { return [...cls].join(' '); }, set className(v) { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => cls.add(c)); },
    classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c),
      toggle: (c, on) => { if (on === undefined ? !cls.has(c) : on) cls.add(c); else cls.delete(c); } },
    appendChild(c) { el.children.push(c); c.parent = el; return c; },
    prepend(c) { el.children.unshift(c); c.parent = el; return c; },
    remove() { if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1); },
    querySelectorAll(sel) { const want = sel.split(',').map((s) => s.trim().split('.')[1]); return el.children.filter((c) => want.some((w) => c.classList.contains(w))); },
    addEventListener() {},
  };
  return el;
}
const iconOf = (li) => li.children.find((c) => c.classList.contains('cast-ic'));

test('every Google Cast and DLNA row leads with its route icon; a failed one is struck through', () => {
  const castList = element('ul'), help = element('details');
  const ctx = {
    castList, receiverTargets: [], pickerShown: false, SpritzCastIcons: icons,
    allDevices: () => [{ name: 'LG', detail: 'DLNA', kind: 'dlna' }, { name: 'LG', detail: 'Cast', kind: 'chromecast' },
      { name: 'Den', detail: 'Cast', kind: 'chromecast', failed: true }],
    castDiscovery: { phase: 'done' }, dlnaDiscovery: { phase: 'done' },
    document: { createElement: element, getElementById: (id) => (id === 'cast-help' ? help : null) },
  };
  vm.createContext(ctx);
  vm.runInContext(slice('function renderCastMenu() {', '\n// A line under each track menu'), ctx);
  vm.runInContext('renderCastMenu()', ctx);
  const rows = castList.children;
  assert.equal(rows.length, 3);
  assert.equal(iconOf(rows[0]).innerHTML, icons.rowIcon('dlna'));
  assert.equal(iconOf(rows[1]).innerHTML, icons.rowIcon('chromecast'));
  assert.equal(iconOf(rows[2]).innerHTML, icons.rowIcon('chromecast', 'failed'));
});

test('searching and nothing-found rows have different icons', () => {
  const run = (phase) => {
    const castList = element('ul');
    const ctx = { castList, receiverTargets: [], pickerShown: false, SpritzCastIcons: icons, allDevices: () => [],
      castDiscovery: { phase }, dlnaDiscovery: { phase: 'done' }, document: { createElement: element, getElementById: () => null } };
    vm.createContext(ctx);
    vm.runInContext(slice('function renderCastMenu() {', '\n// A line under each track menu'), ctx);
    vm.runInContext('renderCastMenu()', ctx);
    return iconOf(castList.children[0]).innerHTML;
  };
  assert.equal(run('searching'), icons.svg('device-searching'));
  assert.equal(run('done'), icons.svg('device-none'));
});

test('the AirPlay row has our glyph in the same icon column as every other row', () => {
  const row = html.slice(html.indexOf('id="cast-airplay-row"'), html.indexOf('</li>', html.indexOf('id="cast-airplay-row"')));
  assert.match(row, /class="cast-ic" data-icon="airplay"/);
  assert.match(css, /#menu-cast li\.cast-airplay, #menu-cast li\.cast-dev, #menu-cast li\.cast-empty \{[^}]*padding-left: 38px/);
  assert.match(cssRule('#menu-cast .cast-ic'), /width: 28px/);
});

test('Spritz Receiver rows: bubbles badge, lit while playing, dashed and classed (not inline-dimmed) when offline', () => {
  const list = element('ul'), section = element('div'), pair = element('div'), menu = element('div');
  const els = { 'receiver-section': section, 'receiver-list': list, 'receiver-pair': pair, 'menu-cast': menu };
  const ctx = { receiverTargets: [{ id: 'a', name: 'LG', status: 'online' }, { id: 'b', name: 'Den', status: 'offline' },
    { id: 'c', name: 'Bed', status: 'online', playback: { state: 'playing', currentTime: 5 } }],
  receiverPending: [], receiverRowsKey: null, receiverStatusEls: [], receiverIconEls: [], SpritzCastIcons: icons,
  SpritzRouteHints: { routeDetail: () => 'Spritz Receiver', routeTooltip: () => '' }, fmtTime: String, closeMenus() {},
  document: { createElement: element, getElementById: (id) => els[id] } };
  vm.createContext(ctx);
  vm.runInContext(slice('function renderReceivers() {', '\n// What the television is actually doing') + slice('function receiverStatusText(', '\n}\n') + '\n}\n' + slice('function receiverIconState(', '\n}\n') + '\n}\n' + slice('function paintReceiverIcon(', '\n}\n') + '\n}\n', ctx);
  vm.runInContext('renderReceivers()', ctx);
  const [on, off, playing] = list.children;
  assert.equal(iconOf(on).innerHTML, icons.rowIcon('receiver'));
  assert.equal(iconOf(off).innerHTML, icons.rowIcon('receiver', 'offline'));
  assert.equal(off.classList.contains('offline'), true);
  assert.equal(off.style.opacity, undefined, 'no inline opacity');
  assert.equal(iconOf(playing).innerHTML, icons.rowIcon('receiver', 'playing'));
});

test('the overlay draws each route with its own glyph, and finished / error badges, all from cast-icons', () => {
  const overlay = html.slice(html.indexOf('<div id="casting-overlay"'), html.indexOf('id="cast-stop"'));
  for (const g of ['airplay', 'cast', 'dlna', 'receiver', 'finished', 'error']) assert.match(overlay, new RegExp(`data-glyph="${g}"`), g);
  assert.match(slice('function enterReceiver(', '\n}'), /setCastRoute\('receiver'\)/);
  assert.match(slice('function enterChromecast(', '\n}'), /setCastRoute\(eng === 'dlna' \? 'dlna' : 'cast'\)/);
  assert.match(source, /function paintStaticIcons\(\)/);
});

test('overlay states: connecting breathes, finished and error swap the badge; a new route clears them', () => {
  const cls = new Set();
  const ctx = { castOverlay: { dataset: {}, classList: { add: (c) => cls.add(c), remove: (...c) => c.forEach((x) => cls.delete(x)), contains: (c) => cls.has(c) } } };
  vm.createContext(ctx);
  vm.runInContext(slice('function setCastRoute(', '\n}\n') + '\n}\n' + slice('function castReached(', '\n}\n') + '\n}\n' + slice('function setCastOverlayState(', '\n}\n') + '\n}\n', ctx);
  vm.runInContext("setCastRoute('dlna')", ctx);
  assert.equal(ctx.castOverlay.dataset.route, 'dlna'); assert.ok(cls.has('connecting'));
  vm.runInContext("setCastOverlayState('finished')", ctx);
  assert.ok(cls.has('finished')); assert.ok(!cls.has('connecting'));
  vm.runInContext("setCastRoute('cast')", ctx);
  assert.ok(!cls.has('finished') && cls.has('connecting'));
  vm.runInContext("setCastOverlayState('error')", ctx);
  assert.ok(cls.has('error'));
  const air = slice('soda.airplay.onEvent((ev) => {', 'castStop.addEventListener');
  assert.match(air.slice(air.indexOf("case 'ended':")), /setCastOverlayState\('finished'\)/);
});

test('overlay CSS: no blue and no glow; only the badge breathes, and Reduce Motion stops it', () => {
  const glyph = cssRule('#casting-overlay .cast-glyph');
  assert.doesNotMatch(glyph, /--accent|drop-shadow|filter/);
  assert.match(css, /#casting-overlay\.connecting \.ci-badge \{[^}]*animation: ciBreathe 1\.6s/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.ci-breathe[^@]*\.ci-dot[^@]*animation: none/);
  for (const m of css.matchAll(/(^|\n)([^\n{]*\.ci[\w-]*[^\n{]*)\{([^}]*)\}/g)) assert.doesNotMatch(m[3], /--accent/, m[2]);
});

test('the selected-row tick is an icon in --text-strong, not a blue text character', () => {
  const r = cssRule('.menu li.active::after');
  assert.doesNotMatch(r, /'✓'|--accent/);
  assert.match(r, /--text-strong/);
});

test('the toolbar Cast button stays visible while casting and shows the route', () => {
  for (const fn of ['function enterCasting() {', 'function enterChromecast(', 'function enterReceiver(']) {
    assert.doesNotMatch(slice(fn, '\n}'), /castBtn\.classList\.add\('hidden'\)/, fn);
  }
  const btn = element('button'); btn.classList.add('hidden'); const ic = element('span');
  const ctx = { castBtn: btn, castBtnIc: ic, engine: 'airplay', st: { loaded: false }, castable: false, castDiscovering: true,
    receiverPending: [], receiverTargets: [], castErrorUntil: 0, castDiscovery: { phase: 'done' }, dlnaDiscovery: { phase: 'done' },
    SpritzCastIcons: icons, Date, soda: {}, castIconsReady: true, castBtnState: null };
  vm.createContext(ctx);
  vm.runInContext(slice('function refreshCast() {', '\n// 4K source?') + slice('function paintCastButton() {', '\n}\n') + '\n}\n', ctx);
  vm.runInContext('refreshCast()', ctx);
  assert.equal(btn.classList.contains('hidden'), false);
  assert.equal(ic.innerHTML, icons.toolbarState({ engine: 'airplay' }).svg);
  assert.equal(btn.classList.contains('casting'), true);
  ctx.engine = 'mpv'; ctx.castErrorUntil = Date.now() + 5000;
  vm.runInContext('refreshCast()', ctx);
  assert.equal(ic.innerHTML, icons.svg('device-error'));
  assert.equal(btn.classList.contains('cast-error'), true);
});

test('Stop and Return to Mac: their own icons; Return to Mac does not turn red', () => {
  const stop = element('button'), ic = element('span'), label = element('span');
  const ctx = { castStop: stop, castStopIc: ic, castStopLabel: label, SpritzCastIcons: icons, SpritzPlatformWords: require('../src/renderer/platform-words') };
  vm.createContext(ctx);
  vm.runInContext(slice('function setStopControl(', '\n}\n') + '\n}\n', ctx);
  vm.runInContext("setStopControl('receiver')", ctx);
  assert.equal(label.textContent, 'Return to Mac'); assert.equal(ic.innerHTML, icons.svg('return-mac'));
  assert.equal(stop.classList.contains('return'), true);
  vm.runInContext("setStopControl('airplay')", ctx);
  assert.equal(label.textContent, 'Stop AirPlay'); assert.equal(ic.innerHTML, icons.svg('stop'));
  assert.equal(stop.classList.contains('return'), false);
  assert.match(css, /#cast-stop:not\(\.return\):hover/);
});

test('hand-back notes differ: back by choice vs the TV stopped', () => {
  const body = slice('function showHandBack() {', '\n}');
  assert.match(body, /n\.byUser \? 'return-mac' : 'device-stopped'/);
  assert.match(html, /id="handback-play"><span class="ci-slot" data-icon="play"><\/span>Play/);
});

test('toasts carry a severity icon, and cast failures say error / warning', () => {
  const status = element('div'); status.replaceChildren = (...c) => { status.children = c; };
  const ctx = { $: () => status, clearTimeout() {}, setTimeout() {},
    SpritzCastIcons: icons, SpritzPlatformWords: require('../src/renderer/platform-words'), document: { createElement: element } };
  vm.createContext(ctx);
  vm.runInContext(slice('const toastEl = ', 'function showSponsorToast') + slice('function toastIcon(', '\n}\n') + '\n}\n', ctx);
  vm.runInContext("toast('DLNA: failed', 2000, 'error')", ctx);
  assert.equal(status.children[0].innerHTML, icons.svg('toast-error'));
  assert.ok(status.children[0].classList.contains('error'));
  assert.match(slice('function armCastWatchdog(', '\n}'), /, 'warning'\)/);
  assert.match(source, /toast\('DLNA: ' \+ ev\.message, 2600, 'error'\)/);
  assert.match(source, /toast\('AirPlay: ' \+ \(ev\.message \|\| 'playback failed'\), 3000, 'error'\)/);
  assert.match(source, /toast\('Paired', 2000, 'success'\)/);
});
