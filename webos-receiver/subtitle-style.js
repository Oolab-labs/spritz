(function (root) {
  'use strict';
  /* How subtitles look on this TV (mockup tv-redesign/up-to-par, "substyle"). The TV draws them itself and takes size,
   * colour and box from ::cue, live (tested on an LG 2026-12-22). `show`: the sample's size in the card. Medium, white on
   * black, is the TV's own look: css() is then empty and nothing is touched. Pure ES5, tested in node. */
  var SIZES = [{ label: 'Smallest', px: 32, show: 30 }, { label: 'Small', px: 42, show: 38 }, { label: 'Medium', px: 54, show: 46 },
    { label: 'Large', px: 68, show: 56 }, { label: 'Largest', px: 86, show: 66 }];
  var PRESETS = [{ label: 'White on black', color: '#fff', box: 'rgba(0,0,0,.8)' }, { label: 'Black on grey', color: '#111', box: 'rgba(190,195,203,.8)' },
    { label: 'Yellow on black', color: '#ffe600', box: 'rgba(0,0,0,.8)' }, { label: 'White, no box', color: '#fff', box: 'transparent' }];
  var USUAL = { size: 2, preset: 0 };
  function pick(v, list, usual) { return typeof v === 'number' && list[v] ? v : usual; }
  function parse(text) {
    var v = null;
    try { v = JSON.parse(text); } catch (e) {}
    return { size: pick(v && v.size, SIZES, USUAL.size), preset: pick(v && v.preset, PRESETS, USUAL.preset) };
  }
  function css(style) {
    if (style.size === USUAL.size && style.preset === USUAL.preset) return '';
    var p = PRESETS[style.preset];
    return 'video::cue{font-size:' + SIZES[style.size].px + 'px;color:' + p.color + ';background:' + p.box + ';text-shadow:' +
      (p.box === 'transparent' ? '0 0 4px #000,0 0 4px #000,0 2px 6px #000,0 0 12px rgba(0,0,0,.8)' : 'none') + '}';
  }
  /* The card: row 0 is sizes, row 1 presets; `col` is where the remote is. What shows is the saved style with that one
   * choice tried on it, so leaving a row without OK puts the row back. */
  function open(saved) { return { saved: saved, row: 0, col: saved.size }; }
  function look(menu) { return menu.row ? { size: menu.saved.size, preset: menu.col } : { size: menu.col, preset: menu.saved.preset }; }
  function side(menu, step) { menu.col = Math.max(0, Math.min((menu.row ? PRESETS : SIZES).length - 1, menu.col + step)); }
  function row(menu, to) { if (menu.row !== to) { menu.row = to; menu.col = to ? menu.saved.preset : menu.saved.size; } }
  function keep(menu) { menu.saved = look(menu); return menu.saved; }
  var api = { SIZES: SIZES, PRESETS: PRESETS, parse: parse, css: css, open: open, look: look, side: side, row: row, keep: keep };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzSubtitleStyle = api;
})(typeof window !== 'undefined' ? window : this);
