(function (root) {
  'use strict';
  /* opts.timing: the current subtitle offset, as a label. When given, Subtitles ends with a "Timing" row. */
  function open(kind, tracks, opts) {
    var items = kind === 'subtitle' ? [{ id: 'off', title: 'Off', selected: !tracks.some(function (t) { return t.selected; }) }].concat(tracks) : tracks.slice();
    if (kind === 'subtitle' && opts && opts.timing) items.push({ id: 'timing', timing: true, value: opts.timing });
    var selected = items.findIndex(function (t) { return t.selected; });
    return { kind: kind, items: items, index: Math.max(0, selected) };
  }
  function move(menu, delta) {
    menu.index = Math.max(0, Math.min(menu.items.length - 1, menu.index + delta));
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
  function detail(item) {
    if (item.timing) return item.value || '';
    if (item.id === 'off') return 'No subtitles';
    var parts = [], title = plainTitle(item.title || '');
    if (title && title.toLowerCase() !== label(item).toLowerCase()) parts.push(title);
    if (item.selected) parts.push(item.readyState === 1 ? 'Preparing…' : item.readyState === 3 ? 'Unavailable · select to retry' : '');
    // Unselected rows need no repeated instruction; OK already selects the focused row.
    return parts.filter(function (part) { return !!part; }).join(' · ');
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
  var api = { open: open, move: move, choice: choice, refresh: refresh, label: label, detail: detail, tags: tags, audioFormat: audioFormat };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzTrackMenu = api;
})(typeof window !== 'undefined' ? window : this);
