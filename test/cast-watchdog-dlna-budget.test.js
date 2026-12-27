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
// `again`: what the person does after the first pick, on the same page. The last pick's watchdog and route are returned.
function pick(device, { fourK = false, local = false, dlnaTwin = false, again = [] } = {}) {
  const timers = new Map();
  let nextId = 1;
  const castList = element('ul');
  const loads = [], said = [];
  const ctx = {
    castList, receiverTargets: [], allDevices: () => [device], pickerShown: false,
    castDiscovery: { phase: 'done' }, dlnaDiscovery: { phase: 'done' },
    document: { createElement: element, getElementById: () => null },
    spinner: { classList: { add() {}, remove() {} } },
    setTimeout: (fn, ms) => { const id = nextId++; timers.set(id, ms); return id; },
    clearTimeout: (id) => { timers.delete(id); },
    toast: (m) => said.push(m), closeMenus() {}, leaveReceiverForCast() {}, lastCastAttempt: null,
    URL, dlnaDevices: dlnaTwin ? [{ name: 'LG', location: 'http://10.0.0.5:1400/desc.xml' }] : [], is4kSource: () => fourK, currentLocalPath: local ? '/m.mkv' : null,
    soda: { dlna: { load: () => loads.push('dlna') }, cast: { load: () => loads.push('cast') } },
  };
  vm.createContext(withCastIcons(ctx));
  vm.runInContext(
    slice('const CAST_WATCHDOG_MS', 'const hideSpinner = ') +
    slice('const showSpinner = ', '\n// Cast/DLNA handoff watchdog') +
    slice('const dlnaHostOf = ', '\n// ---- Spritz Receivers') +
    slice('function renderCastMenu() {', '\n// A line under each track menu') +
    '\nrenderCastMenu();', ctx);
  const li = castList.children.find((c) => c.listeners.click);
  assert.ok(li, 'no clickable device row');
  li.listeners.click();
  for (const step of again) {
    timers.clear();
    if (step.film) ctx.currentLocalPath = step.film;
    if (step.pick) { ctx.allDevices = () => [step.pick]; castList.children.length = 0; vm.runInContext('renderCastMenu()', ctx); castList.children.find((c) => c.listeners.click).listeners.click(); }
    if (step.dlna) vm.runInContext(`loadOverDlna(${JSON.stringify(step.dlna)})`, ctx);
  }
  if (again.length && !again.at(-1).pick) return { loads };
  const armed = [...timers.values()];
  assert.equal(armed.length, 1, 'exactly one watchdog should be armed');
  return { ms: armed[0], route: loads.at(-1), loads, said };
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

// A TV may refuse a film over DLNA (some do with Dolby Vision) or leave out its image-based subtitles. Google Cast was the
// way round that, and every pick of it on a TV that offers both was sent over DLNA again.
const CAST = { kind: 'chromecast', name: 'LG', ref: '10.0.0.5', host: '10.0.0.5' };
const DLNA = { kind: 'dlna', name: 'LG', ref: 'http://10.0.0.5:1400/desc.xml', host: '10.0.0.5' };
const FOURK = { fourK: true, local: true, dlnaTwin: true };

test('a 4K file: Google Cast picked again after DLNA has had it goes to Google Cast', () => {
  const r = pick(CAST, { ...FOURK, again: [{ pick: CAST }] });
  assert.deepEqual(r.loads, ['dlna', 'cast']);
  assert.ok(r.said.some((m) => /pick it again/.test(m)), 'the first pick says how to get Google Cast');
  assert.ok(r.ms < 70000, 'with the watchdog for Google Cast');
});

test('a 4K file sent over DLNA by its own row: Google Cast picked next goes to Google Cast', () => {
  assert.deepEqual(pick(DLNA, { ...FOURK, again: [{ pick: CAST }] }).loads, ['dlna', 'cast']);
});

test('it stays Google Cast however often it is picked, until DLNA is chosen for another film', () => {
  assert.deepEqual(pick(CAST, { ...FOURK, again: [{ pick: CAST }, { pick: CAST }] }).loads, ['dlna', 'cast', 'cast']);
  assert.deepEqual(pick(CAST, { ...FOURK, again: [{ film: '/other.mkv', pick: CAST }] }).loads, ['dlna', 'dlna']);
});

test('what DLNA did on one TV says nothing about another', () => {
  const bedroom = { kind: 'dlna', name: 'Bedroom', ref: 'http://10.0.0.9:1400/desc.xml', host: '10.0.0.9' };
  assert.deepEqual(pick(bedroom, { ...FOURK, again: [{ pick: CAST }] }).loads, ['dlna', 'dlna']);
});

test('an episode the TV got over DLNA by itself counts too', () => {
  assert.deepEqual(pick(DLNA, { ...FOURK, again: [{ film: '/e2.mkv', dlna: DLNA.ref }, { pick: CAST }] }).loads, ['dlna', 'dlna', 'cast']);
});
