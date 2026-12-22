'use strict';
const withCastIcons = require('./helpers/cast-icon-stubs');
// The renderer's cast watchdog ("<TV> isn't responding") was a flat 45 s, but a DLNA load in main can
// legitimately take longer than that before it answers either way: Stop (10 s budget, always sent first to
// unstick a wedged LG), SetAVTransportURI (20 s), Play (20 s), a 2 s grace, then GetTransportInfo (2.5 s) to
// see whether a timed-out Play really started — 54.5 s. On a slow LG the warning could appear just before
// the cast succeeded, or before main itself handed the film back to the Mac. The watchdog is for a TV that
// never answers, so on every route it must outlast main's own worst case for that route.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const source = read('src/renderer/renderer.js');
const dlnaSrc = read('src/main/dlna.js');
const castSrc = read('src/main/cast.js');
const slice = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return source.slice(a, b); };

// Main's worst-case DLNA load, read from dlna.js itself so raising a SOAP budget there fails this test
// instead of silently reopening the gap.
function dlnaWorstCaseMs() {
  const lit = /const SOAP_TIMEOUT = \{([^}]*)\}/.exec(dlnaSrc);
  assert.ok(lit, 'SOAP_TIMEOUT literal not found in dlna.js');
  const budget = (k) => { const m = new RegExp('\\b' + k + ':\\s*(\\d+)').exec(lit[1]); assert.ok(m, k); return +m[1]; };
  const grace = /Math\.round\((\d+) \* TSCALE\)\)\); \/\/ scaled with the SOAP budgets/.exec(dlnaSrc);
  assert.ok(grace, 'Play-timeout grace not found in dlna.js');
  return budget('Stop') + budget('SetAVTransportURI') + budget('Play') + +grace[1] + budget('GetTransportInfo');
}
// Main's worst-case Chromecast connect: a 12 s connect timeout, one wake (arp lookup up to 2 s, then 4 s)
// and the same 12 s again.
function castWorstCaseMs() {
  const connect = /\}, (\d+)\);\n\s*c\.on\('error'/.exec(castSrc);
  const arp = /'\/usr\/sbin\/arp', \['-n', host\], \{ timeout: (\d+) \}/.exec(castSrc);
  const settle = /fullConnect\(\); \}, (\d+)\)\);/.exec(castSrc);
  assert.ok(connect && arp && settle, 'cast.js connect/wake timings not found');
  return 2 * +connect[1] + +arp[1] + +settle[1];
}

function element(tag) {
  const cls = new Set();
  const el = {
    children: [], title: '', textContent: '', parent: null, listeners: {},
    get className() { return [...cls].join(' '); }, set className(v) { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => cls.add(c)); },
    classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c), toggle() {} },
    appendChild(c) { el.children.push(c); c.parent = el; return c; },
    remove() {}, querySelectorAll: () => [],
    addEventListener(t, fn) { el.listeners[t] = fn; },
  };
  return el;
}

// Pick a device from the real cast menu and return the delay the watchdog was armed with.
function pick(device, { fourK = false, local = false, dlnaTwin = false } = {}) {
  const timers = new Map();
  let nextId = 1;
  const castList = element('ul');
  const loads = [];
  const ctx = {
    castList, receiverTargets: [], allDevices: () => [device], pickerShown: false,
    castDiscovery: { phase: 'done' }, dlnaDiscovery: { phase: 'done' },
    document: { createElement: element, getElementById: () => null },
    spinner: { classList: { add() {}, remove() {} } },
    setTimeout: (fn, ms) => { const id = nextId++; timers.set(id, ms); return id; },
    clearTimeout: (id) => { timers.delete(id); },
    toast() {}, closeMenus() {}, leaveReceiverForCast() {}, lastCastAttempt: null,
    dlnaRefForHost: () => (dlnaTwin ? 'dlna-ref' : null), is4kSource: () => fourK, currentLocalPath: local ? '/m.mkv' : null,
    soda: { dlna: { load: () => loads.push('dlna') }, cast: { load: () => loads.push('cast') } },
  };
  vm.createContext(withCastIcons(ctx));
  vm.runInContext(
    slice('const CAST_WATCHDOG_MS', 'const hideSpinner = ') +
    slice('const showSpinner = ', '\n// Cast/DLNA handoff watchdog') +
    slice('function renderCastMenu() {', '\n// A line under each track menu') +
    '\nrenderCastMenu();', ctx);
  const li = castList.children.find((c) => c.listeners.click);
  assert.ok(li, 'no clickable device row');
  li.listeners.click();
  const armed = [...timers.values()];
  assert.equal(armed.length, 1, 'exactly one watchdog should be armed');
  return { ms: armed[0], route: loads[0] };
}

test('main worst cases read from the source (sanity)', () => {
  assert.equal(dlnaWorstCaseMs(), 54500);
  assert.equal(castWorstCaseMs(), 30000);
});

test('a DLNA pick outlasts main’s worst-case DLNA load', () => {
  const r = pick({ kind: 'dlna', name: 'LG', ref: 'loc' });
  assert.equal(r.route, 'dlna');
  assert.ok(r.ms > dlnaWorstCaseMs() + 10000, `watchdog ${r.ms} ms fires before main’s DLNA load can (${dlnaWorstCaseMs()} ms)`);
});

test('a Chromecast row auto-routed to DLNA for a 4K local file outlasts the DLNA load too', () => {
  const r = pick({ kind: 'cast', name: 'LG', ref: 'h', host: '10.0.0.5' }, { fourK: true, local: true, dlnaTwin: true });
  assert.equal(r.route, 'dlna');
  assert.ok(r.ms > dlnaWorstCaseMs() + 10000, `watchdog ${r.ms} ms fires before main’s DLNA load can (${dlnaWorstCaseMs()} ms)`);
});

test('a Chromecast pick outlasts main’s worst-case connect, wake and retry', () => {
  const r = pick({ kind: 'cast', name: 'LG', ref: 'h', host: '10.0.0.5' });
  assert.equal(r.route, 'cast');
  assert.ok(r.ms > castWorstCaseMs() + 10000, `watchdog ${r.ms} ms fires before main’s cast connect can (${castWorstCaseMs()} ms)`);
});
