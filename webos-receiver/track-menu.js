(function (root) {
  'use strict';
  /* The minimal picker (mockup tracks-minimal, 2026-12-21). opts.timing: the current subtitle offset; when given,
   * Subtitles ends with "Subtitle timing". opts.prefer: "your languages". Subtitles open as Off, the tracks in
   * your languages (file order), a gap, every other track A-Z by the name the row shows, then Subtitle timing.
   * Rows show a name only: menu.name(menu, i). */
  /* Releases label tracks with ISO 639-2 codes (B or T form: "ger"/"deu"); the TV's own language is "en-GB". Both
   * reduce to the 2-letter code so "your languages" match (measured on the E03 pack, 2026-12-21). */
  var ISO2 = { eng: 'en', ara: 'ar', chi: 'zh', zho: 'zh', cze: 'cs', ces: 'cs', dan: 'da', dut: 'nl', nld: 'nl', fin: 'fi',
    fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', gre: 'el', ell: 'el', heb: 'he', hrv: 'hr', hun: 'hu', ind: 'id', ita: 'it',
    jpn: 'ja', kor: 'ko', may: 'ms', msa: 'ms', nor: 'no', nob: 'no', nno: 'no', pol: 'pl', por: 'pt', rum: 'ro', ron: 'ro',
    rus: 'ru', spa: 'es', swe: 'sv', tha: 'th', tur: 'tr', ukr: 'uk', vie: 'vi', hin: 'hi', ben: 'bn', bul: 'bg', cat: 'ca',
    est: 'et', lav: 'lv', lit: 'lt', slo: 'sk', slk: 'sk', slv: 'sl', srp: 'sr', ice: 'is', isl: 'is', per: 'fa', fas: 'fa',
    tam: 'ta', tel: 'te', urd: 'ur', baq: 'eu', eus: 'eu', glg: 'gl', mal: 'ml', kan: 'kn', mar: 'mr' };
  function base(lang) {
    var b = String(lang || '').toLowerCase().split(/[-_]/)[0];
    if (b === 'nb' || b === 'nn') b = 'no';
    b = ISO2[b] || b;
    return b && b !== 'und' ? b : '';
  }
  var COMMENTARY = /\bcommentary\b/i;
  /* What each row says. Subtitles: the language, what the title adds ("Chinese (Simplified)", "Japanese (Signs &
   * Songs)"; never a bare code), then [CC] or (Forced); rows that still read the same get their place ("Spanish (2)").
   * Audio: the language, "Commentary" when the release says so, and the rest of a title only to tell rows apart
   * ("Japanese 5.1" reads "Japanese"). */
  function rowNames(kind, items) {
    var out = items.map(function (t, i) {
      if (t.id === 'off' || t.timing) return label(t);
      var n = label(t, kind === 'subtitle' ? i : i + 1), tg = tags(t), more = kind === 'subtitle' ? extra(t) : '';
      if (more && more.toLowerCase() !== n.toLowerCase()) n += ' (' + more + ')';
      if (tg.indexOf('SDH') !== -1) n += ' [CC]';
      if (tg.indexOf('FORCED') !== -1) n += ' (Forced)';
      if (kind === 'audio' && COMMENTARY.test(t.title || '') && !/commentary/i.test(n)) n += ' \u00b7 Commentary';
      return n;
    });
    var groups = {};
    out.forEach(function (n, i) { (groups[n] = groups[n] || []).push(i); });
    Object.keys(groups).forEach(function (n) {
      var g = groups[n];
      if (g.length < 2) return;
      g.forEach(function (i, k) {
        var more = kind === 'audio' ? extra(items[i]).replace(COMMENTARY, '').trim() : '';
        if (more) out[i] += ' \u00b7 ' + more;
        else if (k > 0) out[i] += kind === 'audio' ? ' \u00b7 ' + (k + 1) : ' (' + (k + 1) + ')';
      });
    });
    return out;
  }
  function open(kind, tracks, opts) {
    opts = opts || {};
    var items, gapAt = -1;
    if (kind === 'subtitle') {
      var bases = (opts.prefer || []).map(base).filter(function (b) { return !!b; });
      // Without opts.prefer there are no "your languages": Off, then A-Z.
      var own = !opts.prefer ? [] : tracks.filter(function (t) { return t.selected || bases.indexOf(base(t.lang)) !== -1; });
      var rest = tracks.filter(function (t) { return own.indexOf(t) === -1; });
      var all = rowNames('subtitle', [{ id: 'off' }].concat(tracks)).slice(1);
      var nameOf = function (t) { return all[tracks.indexOf(t)]; };
      rest.sort(function (x, y) { return nameOf(x).localeCompare(nameOf(y)) || tracks.indexOf(x) - tracks.indexOf(y); });
      items = [{ id: 'off', title: 'Off', selected: !tracks.some(function (t) { return t.selected; }) }].concat(own, rest);
      if (own.length && rest.length) gapAt = 1 + own.length;
      var names = ['Off'].concat(own.map(nameOf), rest.map(nameOf));
      if (opts.timing) { items.push({ id: 'timing', timing: true, value: opts.timing }); names.push(label(items[items.length - 1])); }
    } else {
      items = tracks.slice();
      names = rowNames('audio', items);
    }
    var selected = items.findIndex(function (t) { return t.selected; });
    return { kind: kind, items: items, names: names, gapAt: gapAt, index: Math.max(0, selected) };
  }
  function name(menu, index) { return menu.names && menu.names[index] != null ? menu.names[index] : label(menu.items[index], index + 1); }
  /* Rows scroll under a fixed focus line, the fifth row (mockup frame 2). Worked out, not measured: no layout read
   * per key press on the TV. */
  var ROW = 74, GAP = 30, LINE = 4;
  function scrollFor(menu, index) {
    var top = index * ROW + (menu.gapAt > 0 && index >= menu.gapAt ? GAP : 0);
    return Math.max(0, top - LINE * ROW);
  }
  /* The last two subtitle languages picked on this TV, newest first, as base languages. */
  function remember(list, lang) {
    var b = base(lang), out = (list || []).filter(function (x) { return x !== b; });
    if (b) out.unshift(b);
    return out.slice(0, 2);
  }
  /* One press past an end wraps: Up from Off is Subtitle timing, two presses from your language. Longer jumps stop at the end. */
  function move(menu, delta) {
    var n = menu.items.length;
    if (!n) return null;
    var to = menu.index + delta;
    if (to < 0) to = delta === -1 ? n - 1 : 0;
    else if (to >= n) to = delta === 1 ? 0 : n - 1;
    menu.index = to;
    return menu.items[menu.index] || null;
  }
  function choice(menu) { return menu.items[menu.index] || null; }
  function refresh(menu, tracks, opts) {
    var item = choice(menu), next = open(menu.kind, tracks, opts);
    var index = item ? next.items.findIndex(function (t) { return t.id === item.id; }) : -1;
    if (index !== -1) next.index = index;
    return next;
  }
  // One DisplayNames for the menu's life: building one per label() cost about two ICU constructions per
  // row on every Up/Down, and a 40-track menu lagged on the TV.
  var names = null;
  /* `number`: the track's place in its list, so an unnamed one reads "Track 4", not a second "Track" (mockup
   * next-ui tracks-next). */
  function label(item, number) {
    if (item.timing) return 'Subtitle timing';
    if (item.id === 'off') return 'Off';
    var language = item.lang && item.lang !== 'und' ? item.lang : '';
    try {
      if (language && typeof Intl !== 'undefined' && Intl.DisplayNames) {
        names = names || new Intl.DisplayNames(['en'], { type: 'language' });
        language = names.of(language);
      }
    } catch (e) {}
    return language || item.title || ('Track' + (number ? ' ' + number : ''));
  }
  /* Forced and SDH as tags (2026-12-15, mockup tracks-next): from the Mac's flags when it sends them, else from words
   * in the title. They are then left out of the detail. */
  var FORCED = /\bforced\b/i, SDH = /\b(sdh|cc|hearing[ -]impaired)\b/i;
  function tags(item) {
    if (!item || item.timing || item.id === 'off') return [];
    var title = item.title || '', out = [];
    if (item.forced === true || FORCED.test(title)) out.push('FORCED');
    if (item.sdh === true || SDH.test(title)) out.push('SDH');
    return out;
  }
  function plainTitle(title) {
    return title.replace(/[\[(]\s*(forced|sdh|cc)\s*[\])]/ig, ' ').replace(/\b(forced|sdh|cc|hearing[ -]impaired)\b/ig, ' ')
      .replace(/[\s\-\u2013\u00b7,]+$/, '').replace(/^[\s\-\u2013\u00b7,]+/, '').replace(/\s{2,}/g, ' ');
  }
  /* What a title says beyond the language: "Simplified" from "Simplified", "2" from "SPA · 2", nothing from "ENG". */
  function extra(item) {
    var title = plainTitle(item.title || ''), code = String(item.lang || '').toLowerCase(), name = label(item).toLowerCase();
    var words = title.split(/[\s\u00b7\-\u2013,()\[\]]+/).filter(function (w) {
      var l = w.toLowerCase();
      return l && l !== code && l !== base(code) && l !== name;
    });
    return words.join(' ');
  }
  /* Only what the viewer must know: Subtitle timing's value and a selected track's state. Names carry the rest. */
  function detail(item) {
    if (item.timing) return item.value || '';
    if (item.selected) return item.readyState === 1 ? 'Preparing\u2026' : item.readyState === 3 ? 'Unavailable \u00b7 select to retry' : '';
    return '';
  }
  /* "5.1 · E-AC-3" for an audio track, from what the Mac probed (mockup tracks-next). Nothing when it sent neither. */
  var CODECS = { aac: 'AAC', ac3: 'AC-3', eac3: 'E-AC-3', dts: 'DTS', truehd: 'TrueHD', flac: 'FLAC', opus: 'Opus', mp3: 'MP3', mp2: 'MP2', pcm_s16le: 'PCM', pcm_s24le: 'PCM' };
  var LAYOUTS = { 1: 'Mono', 2: '2.0', 6: '5.1', 8: '7.1' }; // 3 could be 2.1 or 3.0: shown as a count
  function audioFormat(item) {
    var parts = [];
    var ch = item && item.channels;
    if (typeof ch === 'number' && ch >= 1) parts.push(LAYOUTS[ch] || ch + ' ch');
    var c = item && typeof item.codec === 'string' ? item.codec : '';
    if (c) parts.push(CODECS[c] || c.toUpperCase());
    return parts.join(' \u00b7 ');
  }
  var api = { open: open, name: name, scrollFor: scrollFor, ROW: ROW, GAP: GAP, remember: remember, move: move, choice: choice, refresh: refresh, label: label, detail: detail, tags: tags, audioFormat: audioFormat };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzTrackMenu = api;
})(typeof window !== 'undefined' ? window : this);
