(function (root) {
  'use strict';
  /* The minimal picker (mockup tracks-minimal, 2026-12-21). opts.timing: the current subtitle offset; when given,
   * Subtitles ends with "Timing"; opts.look: the subtitles' size, and "Size and colours" comes before it. opts.prefer:
   * "your languages". Subtitles open as Off, the tracks in your languages (file order), a gap, every other track A-Z by
   * the name the row shows, then those two. A row is a name, menu.name(menu, i), and on its right detail(item). */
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
   * Songs)"; never a bare code), then (Forced); rows that still read the same get their place ("Spanish (2)"). One for
   * the hard of hearing says so on its right, so it does not read the same.
   * Audio: the language, "Commentary" when the release says so, and the rest of a title only to tell rows apart
   * ("Japanese 5.1" reads "Japanese"). */
  function rowNames(kind, items) {
    var out = items.map(function (t, i) {
      if (t.id === 'off' || t.timing) return label(t);
      var n = label(t, kind === 'subtitle' ? i : i + 1), tg = tags(t), more = kind === 'subtitle' ? extra(t) : '';
      if (more && more.toLowerCase() !== n.toLowerCase()) n += ' (' + more + ')';
      if (tg.indexOf('FORCED') !== -1) n += ' (Forced)';
      if (kind === 'audio' && COMMENTARY.test(t.title || '') && !/commentary/i.test(n)) n += ' \u00b7 Commentary';
      return n;
    });
    var groups = {};
    out.forEach(function (n, i) { var k = n + (tags(items[i]).indexOf('SDH') !== -1 ? ' *' : ''); (groups[k] = groups[k] || []).push(i); });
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
      if (opts.look && tracks.length) { items.push({ id: 'look', look: true, value: opts.look }); names.push(label(items[items.length - 1])); }
      if (opts.timing) { items.push({ id: 'timing', timing: true, value: opts.timing }); names.push(label(items[items.length - 1])); }
    } else {
      items = tracks.slice();
      names = rowNames('audio', items);
    }
    var selected = items.findIndex(function (t) { return t.selected; });
    return { kind: kind, items: items, names: names, gapAt: gapAt, index: Math.max(0, selected) };
  }
  function name(menu, index) { return menu.names && menu.names[index] != null ? menu.names[index] : label(menu.items[index], index + 1); }
  /* The last two subtitle languages picked on this TV, newest first, as base languages. */
  function remember(list, lang) {
    var b = base(lang), out = (list || []).filter(function (x) { return x !== b; });
    if (b) out.unshift(b);
    return out.slice(0, 2);
  }
  /* One press past an end wraps: Up from Off is Timing, two presses from your language. Longer jumps stop at the end. */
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
    if (item.look) return 'Size and colours';
    if (item.timing) return 'Timing';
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
    if (!item || item.timing || item.look || item.id === 'off') return [];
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
  /* The right of a row, only what the viewer must know: what a setting is at, how a selected track is doing, or what sort
   * of track it is. */
  function detail(item) {
    if (item.timing || item.look) return item.value || '';
    if (item.selected && item.readyState === 1) return 'Preparing\u2026';
    if (item.selected && item.readyState === 3) return 'Unavailable';
    return tags(item).indexOf('SDH') !== -1 ? 'For hard of hearing' : layout(item);
  }
  /* "5.1 · E-AC-3" for an audio track, from what the Mac probed (mockup tracks-next). Nothing when it sent neither. */
  var CODECS = { aac: 'AAC', ac3: 'AC-3', eac3: 'E-AC-3', dts: 'DTS', truehd: 'TrueHD', flac: 'FLAC', opus: 'Opus', mp3: 'MP3', mp2: 'MP2', pcm_s16le: 'PCM', pcm_s24le: 'PCM' };
  var LAYOUTS = { 1: 'Mono', 2: '2.0', 6: '5.1', 8: '7.1' }; // 3 could be 2.1 or 3.0: shown as a count
  function layout(item) {
    var ch = item && item.channels;
    return typeof ch === 'number' && ch >= 1 ? LAYOUTS[ch] || ch + ' ch' : '';
  }
  function audioFormat(item) {
    var parts = layout(item) ? [layout(item)] : [];
    var c = item && typeof item.codec === 'string' ? item.codec : '';
    if (c) parts.push(CODECS[c] || c.toUpperCase());
    return parts.join(' \u00b7 ');
  }
  var api = { open: open, name: name, remember: remember, move: move, choice: choice, refresh: refresh, label: label, detail: detail, tags: tags, layout: layout, audioFormat: audioFormat };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzTrackMenu = api;
})(typeof window !== 'undefined' ? window : this);
