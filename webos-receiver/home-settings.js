/* Settings from the home screen (step 5 of the TV app plan, 2026-12-31; approved mockup tv-redesign/whole-app `settings`,
 * `infohome`). The dots in the top corner, where the player has them, open the panel the player has. Only rows that do
 * something today are in it: how subtitles look (subtitle-style.js: kept on this TV, for every film) and Info (info.js).
 * Back goes up one level each time: Info or the sizes, Settings, the dots, the home screen's own button.
 * The page hands over its elements and what it knows (see create); nothing here is said to the Mac.
 * Kept apart from index.html so it can be tested in Node. ES5: the LG's engine is old. */
(function (root) {
  'use strict';
  /* The rows. now: { size: the subtitle size in use, or '' on a TV that cannot change it }. `rule`: a line over the row. */
  function rows(now) {
    var out = [];
    if (now && now.size) out.push({ id: 'subtitles', label: 'Subtitles', value: now.size });
    out.push({ id: 'info', label: 'Info', value: '', rule: out.length > 0 });
    return out;
  }
  /* A list stops at its ends. */
  function move(index, step, length) { return Math.max(0, Math.min(length - 1, index + step)); }

  /* env: {
   *   el(id), document,
   *   home(): the home screen is up with a Mac connected (no film, no pairing, no refusal, no search),
   *   top(node): the remote is on one of the home screen's own buttons, or on nothing,
   *   rest(): put the remote back on the home screen's first button,
   *   changed(): a panel came or went (the row of films makes way for one),
   *   style: SpritzSubtitleStyle, savedStyle(), keepStyle(style),
   *   info(): { sub, rows } for the Info panel, drawInfo(box, rows) }
   * The page calls sync() whenever home may have come or gone, and key() for the arrows, OK and Back. */
  function create(env) {
    var el = env.el, doc = env.document, Style = env.style || null;
    var view = null;                      /* null | 'menu' | 'style' | 'info': the one panel that is up */
    var list = [], buttons = [], index = 0; /* Settings: its rows, their buttons, where the remote is */
    var look = null, cells = [[], []];    /* sizes and colours: see subtitle-style.js */
    var more = el('home-more');

    function node(tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
    function focus(n) { if (n) { try { n.focus({ preventScroll: true }); } catch (e) {} } }
    function panels() {
      el('hset').hidden = view !== 'menu'; el('hstyle').hidden = view !== 'style'; el('hinfo').hidden = view !== 'info';
      more.className = view ? 'open' : '';
    }
    /* Home has gone (the Mac is lost, a film is up, the TV has to pair): the dots and any panel go with it. */
    function sync() {
      var ok = !!env.home();
      if (more.hidden === ok) more.hidden = !ok;
      if (ok) return true;
      if (view) { view = null; panels(); }
      if (doc.activeElement === more && more.blur) more.blur();
      return false;
    }
    function close() { view = null; panels(); env.changed(); focus(more); }

    function openMenu(id) {
      var box = el('hset-options'), i;
      view = 'menu'; box.innerHTML = ''; buttons = [];
      list = rows({ size: Style ? Style.SIZES[env.savedStyle().size].label : '' });
      for (i = 0; i < list.length; i++) {
        if (list[i].rule) box.appendChild(node('hr'));
        buttons.push(box.appendChild(row(list[i], i)));
      }
      index = 0;
      for (i = 0; i < list.length; i++) if (list[i].id === id) index = i;
      panels(); env.changed(); focus(buttons[index]);
    }
    function row(r, i) {
      var b = node('button'); b.type = 'button';
      b.appendChild(node('span', 'track-name', r.label)); b.appendChild(node('span', 'track-detail', r.value));
      b.onfocus = function () { if (view === 'menu') index = i; }; /* the pointer is over it */
      b.onclick = function () { if (view === 'menu') { index = i; pick(); } };
      return b;
    }
    function pick() {
      var r = list[index];
      if (r && r.id === 'subtitles') openStyle(); else if (r) openInfo();
    }

    /* How subtitles look: the player's own card (index.html, openStyleCard), without a film to try them on. */
    function openStyle() {
      var parts = [['hstyle-sizes', Style.SIZES], ['hstyle-presets', Style.PRESETS]];
      look = Style.open(env.savedStyle()); view = 'style';
      for (var r = 0; r < 2; r++) {
        var box = el(parts[r][0]); box.innerHTML = ''; cells[r] = [];
        for (var i = 0; i < parts[r][1].length; i++) cells[r].push(box.appendChild(cell(r, i, parts[r][1][i])));
      }
      panels(); env.changed(); focusStyle();
    }
    function cell(r, i, c) {
      var b = node('button'), s = node('span', r ? 'swatch' : 'sample', 'Aa'); b.type = 'button'; b.setAttribute('aria-label', c.label);
      if (r) { s.style.color = c.color; s.style.background = c.box === 'transparent' ? '#3a4250' : c.box; if (c.box === 'transparent') s.style.textShadow = '0 0 4px #000,0 2px 6px #000'; }
      else s.style.fontSize = c.show + 'px';
      b.appendChild(s);
      b.onfocus = function () { if (view === 'style' && (look.row !== r || look.col !== i)) { look.row = r; look.col = i; paintStyle(); } };
      b.onclick = function () { if (view === 'style') { look.row = r; look.col = i; keepStyle(); } };
      return b;
    }
    function paintStyle() {
      var now = Style.look(look), i;
      for (i = 0; i < cells[0].length; i++) cells[0][i].className = i === look.saved.size ? 'on' : '';
      for (i = 0; i < cells[1].length; i++) cells[1][i].className = i === look.saved.preset ? 'on' : '';
      el('hstyle-size-name').textContent = Style.SIZES[now.size].label;
      el('hstyle-preset-name').textContent = Style.PRESETS[now.preset].label;
    }
    function focusStyle() { paintStyle(); focus(cells[look.row][look.col]); }
    function keepStyle() { env.keepStyle(Style.keep(look)); focusStyle(); }

    function openInfo() {
      var v = env.info();
      view = 'info';
      el('hinfo-sub').textContent = v.sub;
      env.drawInfo(el('hinfo-rows'), v.rows);
      panels(); env.changed(); focus(el('hinfo-back'));
    }

    /* name: 'Up' | 'Down' | 'Left' | 'Right' | 'Enter' | 'Back'. '' when the key is not for this; 'used'; or 'done' for
     * an OK that opened or closed something, so that holding it does no more (held on Info it would open and close it
     * for as long as it was held). Back is never 'done': pressed three times quickly it goes up three levels. */
    function key(name) {
      if (!name || !sync()) return '';
      var a = doc.activeElement;
      if (!view) {
        if (a !== more) { if (name === 'Up' && env.top(a)) { focus(more); return 'used'; } return ''; }
        if (name === 'Enter') { openMenu(); return 'done'; }
        if (name === 'Down' || name === 'Back') env.rest();
        return 'used';
      }
      if (name === 'Enter' && a === more) { close(); return 'done'; } /* OK does what the button under the pointer says */
      if (name === 'Back') { if (view === 'menu') close(); else openMenu(view === 'style' ? 'subtitles' : 'info'); return 'used'; }
      if (view === 'menu') {
        if (name === 'Enter') { pick(); return 'done'; }
        if (name === 'Up' || name === 'Down') index = move(index, name === 'Up' ? -1 : 1, list.length);
        focus(buttons[index]);
      } else if (view === 'style') {
        if (name === 'Enter') { keepStyle(); return 'used'; }
        if (name === 'Left' || name === 'Right') Style.side(look, name === 'Right' ? 1 : -1); else Style.row(look, name === 'Down' ? 1 : 0);
        focusStyle();
      } else {
        if (name === 'Enter') { openMenu('info'); return 'done'; }
        focus(el('hinfo-back'));
      }
      return 'used';
    }

    more.onclick = function () { if (!sync()) return; if (view) close(); else openMenu(); };
    el('hinfo-back').onclick = function () { if (view === 'info') openMenu('info'); };

    return { sync: sync, key: key,
      up: function () { return !!view; },                                   /* a panel is open */
      holds: function () { return !!view || doc.activeElement === more; } }; /* the remote is here, not on the home screen's buttons */
  }

  var api = { rows: rows, move: move, create: create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzHomeSettings = api;
})(typeof window !== 'undefined' ? window : this);
