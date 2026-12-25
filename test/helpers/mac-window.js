'use strict';
// The whole Mac window, run as shipped: its own markup and every script it loads, over a small stand-in for the browser.
// The test is everything outside it: mpv, the main process and the TVs (`soda`), the viewer, and the clock.
//   answers['history.get'] = (...args) => value    what the main process answers (default: undefined)
//   answers.platform = 'win32'                      the computer the preload says this is (default: 'darwin', a Mac)
//   calls('player.load')                           what the window asked for, as plain data
//   emit('cast.onEvent', ev)                       the main process speaking
//   macWindow(answers, 'win32')                    the same window where the preload says it runs on Windows (soda.platform)
const fs = require('fs'), path = require('path'), vm = require('vm');
const DIR = path.join(__dirname, '../../src/renderer');
const html = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');
const VOID = /^(meta|link|img|input|br|hr)$/;
const plain = (v) => v === undefined ? undefined : JSON.parse(JSON.stringify(v));

// "a, .b c" → does this element match? Tags, ids, classes, attributes and descendants: all this window uses.
// A selector is read once and kept: the page asks the same few hundred, thousands of times, and reading them
// again each time was most of what a test that opens this window cost (a slow CI machine ran one file past its limit).
const SELECTORS = new Map();
function compound(s) {
  return (s.match(/[#.]?[\w-]+|\[[^\]]+\]|\*/g) || []).map((p) => {
    if (p === '*') return () => true;
    if (p[0] === '#') { const id = p.slice(1); return (e) => e.id === id; }
    if (p[0] === '.') { const c = p.slice(1); return (e) => e.classList.contains(c); }
    if (p[0] === '[') { const [, k, v] = p.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/) || []; return v === undefined ? (e) => e.hasAttribute(k) : (e) => e.getAttribute(k) === v; }
    const tag = p.toUpperCase(); return (e) => e.tagName === tag;
  });
}
function parsed(selector) {
  let alts = SELECTORS.get(selector);
  if (!alts) { alts = selector.split(',').map((s) => s.replace(/:not\([^)]*\)/g, '').trim().split(/\s+/).map(compound)); SELECTORS.set(selector, alts); }
  return alts;
}
function matches(el, selector) {
  const one = (e, tests) => tests.every((t) => t(e));
  return parsed(selector).some((parts) => {
    let n = parts.length - 1;
    if (!one(el, parts[n])) return false;
    for (let e = el.parentNode; n > 0 && e; e = e.parentNode) if (one(e, parts[n - 1])) n--;
    return n === 0;
  });
}

class El {
  constructor(doc, tag, attrs = {}) {
    Object.assign(this, { doc, tagName: tag.toUpperCase(), attrs, children: [], parentNode: null, handlers: [], text: '', value: attrs.value || '', type: attrs.type || '',
      disabled: 'disabled' in attrs, checked: 'checked' in attrs, title: attrs.title || '', scrollTop: 0, open: false });
    this.style = { setProperty() {}, removeProperty() {} };
    this.dataset = new Proxy({}, { get: (_, k) => typeof k === 'string' ? attrs['data-' + k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())] : undefined,
      set: (_, k, v) => { attrs['data-' + k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())] = String(v); return true; } });
  }
  get id() { return this.attrs.id || ''; } set id(v) { this.attrs.id = v; }
  get className() { return this.attrs.class || ''; } set className(v) { this.attrs.class = String(v); }
  get classList() {
    const now = () => this.className.split(/\s+/).filter(Boolean), put = (l) => { this.className = [...new Set(l)].join(' '); };
    return { contains: (c) => now().includes(c), add: (...c) => put(now().concat(c)), remove: (...c) => put(now().filter((x) => !c.includes(x))),
      toggle: (c, on = !now().includes(c)) => { put(on ? now().concat(c) : now().filter((x) => x !== c)); return !!on; } };
  }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(''); } set textContent(v) { this.replaceChildren(); this.text = String(v); }
  get innerHTML() { return this.text; } set innerHTML(v) { this.replaceChildren(); this.text = ''; }
  get firstChild() { return this.children[0] || null; } get parentElement() { return this.parentNode; } get childNodes() { return this.children; }
  get isConnected() { return this.doc.contains(this); }
  insertBefore(c, ref) { if (c.remove) c.remove(); c.parentNode = this; const i = this.children.indexOf(ref); this.children.splice(i < 0 ? this.children.length : i, 0, c); return c; }
  appendChild(c) { return this.insertBefore(c, null); }
  append(...c) { c.forEach((x) => this.appendChild(typeof x === 'string' ? this.doc.createTextNode(x) : x)); } prepend(c) { this.insertBefore(c, this.firstChild); }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; } remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  replaceChildren(...c) { this.children.forEach((x) => { x.parentNode = null; }); this.children = []; this.text = ''; this.append(...c); }
  contains(n) { for (let e = n; e; e = e.parentNode) if (e === this) return true; return false; }
  matches(s) { return matches(this, s); }
  closest(s) { for (let e = this; e && e.tagName; e = e.parentNode) if (matches(e, s)) return e; return null; }
  querySelectorAll(s) { const out = []; const walk = (e) => e.children.forEach((c) => { if (c.tagName && matches(c, s)) out.push(c); walk(c); }); walk(this); return out; }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  hasAttribute(k) { return k in this.attrs; } getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; } setAttribute(k, v) { this.attrs[k] = String(v); }
  removeAttribute(k) { delete this.attrs[k]; } toggleAttribute(k, on) { if (on) this.attrs[k] = ''; else delete this.attrs[k]; }
  addEventListener(type, fn, o) { this.handlers.push({ type, fn, capture: o === true || !!(o && o.capture) }); }
  removeEventListener(type, fn) { this.handlers = this.handlers.filter((h) => h.type !== type || h.fn !== fn); }
  // Capture from the page down, then up again, as a browser does it.
  dispatchEvent(ev) {
    const chain = []; for (let e = this; e; e = e.parentNode) chain.push(e);
    const at = (e, capture) => { for (const h of e.handlers.slice()) if (!ev.dead && h.type === ev.type && h.capture === capture) h.fn.call(e, ev); if (!capture && !ev.dead && typeof e['on' + ev.type] === 'function') e['on' + ev.type](ev); };
    let stop = false;
    Object.assign(ev, { target: this, preventDefault() { ev.defaultPrevented = true; }, stopPropagation() { stop = true; }, stopImmediatePropagation() { stop = ev.dead = true; } });
    for (const e of chain.slice().reverse()) if (!stop) at(e, true);
    for (const e of chain) if (!stop) at(e, false);
    return !ev.defaultPrevented;
  }
  click(detail = 0) { if (!this.disabled) this.dispatchEvent({ type: 'click', detail }); }
  focus() { this.doc.activeElement = this; } blur() { if (this.doc.activeElement === this) this.doc.activeElement = this.doc.body; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; } getClientRects() { return [1]; }
  scrollIntoView() {} select() {} setPointerCapture() {} releasePointerCapture() {}
}

function page() {
  const doc = new El(null, 'document'); doc.doc = doc;
  Object.assign(doc, { createElement: (t) => new El(doc, t), createTextNode: (t) => ({ textContent: String(t), children: [], parentNode: null, remove() {} }), hidden: false, visibilityState: 'visible' });
  let at = doc;
  for (const m of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:[^>"]|"[^"]*")*)>|([^<]+)/g)) {
    if (m[4] !== undefined) { if (m[4].trim()) at.children.push({ textContent: m[4].trim(), children: [], parentNode: at, remove() {} }); continue; }
    if (m[1]) { for (let e = at; e !== doc; e = e.parentNode) if (e.tagName === m[2].toUpperCase()) { at = e.parentNode; break; } continue; }
    const attrs = {}; for (const a of m[3].matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) attrs[a[1]] = a[2] === undefined ? '' : a[2];
    const el = at.appendChild(new El(doc, m[2], attrs));
    if (!VOID.test(m[2]) && !/\/\s*$/.test(m[3])) at = el;
  }
  doc.body = doc.querySelector('body'); doc.documentElement = doc.querySelector('html'); doc.head = doc.querySelector('head'); doc.activeElement = doc.body;
  doc.getElementById = (id) => doc.querySelector('#' + id);
  return doc;
}

function macWindow(answers = {}, platform) {
  const document = page(), log = [], on = {}, timers = [], store = {};
  let now = Date.UTC(2026, 0, 1);
  const soda = (function at(name) {
    return new Proxy(function () {}, {
      // soda.platform is the one plain value on the bridge: a string, where everything else is something to call.
      get: (_, k) => typeof k === 'symbol' || k === 'then' ? undefined : !name && k === 'platform' ? (platform || (typeof answers.platform === 'string' ? answers.platform : 'darwin')) : at(name ? name + '.' + k : k),
      apply: (_, self, args) => {
        if (/(^|\.)on[A-Z]/.test(name)) { on[name] = args[0]; return () => {}; }
        log.push([name, ...plain(args)]);
        const a = answers[name];
        return Promise.resolve(typeof a === 'function' ? a(...args) : a);
      }
    });
  })('');
  const later = (fn, ms, every) => { timers.push({ fn, at: now + (ms || 0), every: every ? Math.max(1, ms) : 0, id: timers.length + 1 }); return timers.length; };
  const clear = (id) => { const t = timers.find((x) => x.id === id); if (t) t.dead = true; };
  class Clock extends Date { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } }
  const w = { document, soda, navigator: { userAgent: 'x', language: 'en', onLine: true, platform: 'MacIntel' }, console: { log() {}, warn() {}, error: console.error }, URL, Date: Clock, performance: { now: () => now },
    localStorage: { getItem: (k) => k in store ? store[k] : null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } }, location: { href: '' },
    setTimeout: (f, ms) => later(f, ms), setInterval: (f, ms) => later(f, ms, true), clearTimeout: clear, clearInterval: clear, requestAnimationFrame: (f) => later(f, 16), cancelAnimationFrame: clear,
    matchMedia: () => ({ matches: false, addEventListener() {} }), getComputedStyle: () => ({ getPropertyValue: () => '' }), innerWidth: 1280, innerHeight: 720, devicePixelRatio: 2, screen: {},
    Event: function (type) { this.type = type; }, handlers: [], addEventListener: El.prototype.addEventListener, removeEventListener: El.prototype.removeEventListener };
  w.window = w; w.self = w;
  vm.createContext(w);
  for (const s of document.querySelectorAll('script')) vm.runInContext(fs.readFileSync(path.join(DIR, s.getAttribute('src')), 'utf8'), w, { filename: s.getAttribute('src') });
  const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); };
  return {
    w, answers, settle, log, el: (id) => document.getElementById(id), run: (code) => vm.runInContext(code, w),
    calls: (name) => log.filter((c) => c[0] === name).map((c) => c.slice(1)), forget: () => { log.length = 0; },
    emit: async (name, ev) => { on[name](ev); await settle(); },
    // A key as the viewer presses it: on what has the focus.
    key: async (keyCode, key, more) => { document.activeElement.dispatchEvent({ type: 'keydown', keyCode, key, ...more }); await settle(); },
    click: async (el) => { el.dispatchEvent({ type: 'mousedown', button: 0 }); el.click(1); await settle(); },
    tick: async (ms) => {
      const end = now + ms;
      for (;;) {
        const t = timers.filter((x) => !x.dead && x.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!t) break;
        now = Math.max(now, t.at); if (t.every) t.at = now + t.every; else t.dead = true;
        t.fn(); await settle();
      }
      now = end;
    }
  };
}

module.exports = { macWindow };
