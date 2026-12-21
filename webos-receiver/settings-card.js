(function (root) {
  'use strict';
  /* The Settings card (mockup tv-redesign/up-to-par, "settings"): the same choices as the icons, with what is on now.
   * now: { subtitle, subtitles (how many), audio, audios (how many), episode }. A choice of one is shown but cannot be
   * picked. Pure ES5, tested in node. */
  function rows(now) {
    var out = [{ id: 'subtitle', label: 'Subtitles', value: now.subtitles ? now.subtitle : 'None', open: now.subtitles > 0 }];
    if (now.audios) out.push({ id: 'audio', label: 'Audio', value: now.audio, open: now.audios > 1 });
    if (now.episode) out.push({ id: 'episodes', label: 'Episodes', value: now.episode, open: true });
    return out;
  }
  function first(list, id) {
    var i;
    for (i = 0; i < list.length; i++) if (list[i].open && list[i].id === id) return i;
    for (i = 0; i < list.length; i++) if (list[i].open) return i;
    return -1;
  }
  /* The next row that can be picked, round the ends. */
  function move(list, index, step) {
    for (var n = 1; n <= list.length; n++) {
      var at = ((index + step * n) % list.length + list.length) % list.length;
      if (list[at].open) return at;
    }
    return index;
  }
  var api = { rows: rows, first: first, move: move };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzSettingsCard = api;
})(typeof window !== 'undefined' ? window : this);
