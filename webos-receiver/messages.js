(function (root) {
  'use strict';
  /* One message at a time over a film (design 2026-12-22, tv-redesign/whole-app): one box, where the panels open. Up to
   * three used to stack there. This picks which has it. Pure and ES5, tested in node.
   *
   * up: what each part of the page has to say, or null. { mark: 'warn' | 'spin' | '', t: what happened, h: what to do,
   * ask: ids of its buttons, still: it explains why the picture stands still, ms: how long it is up once seen }.
   *
   * What answers a key comes first (the episode card), then a question, then what passes by, then what lasts. */
  var ORDER = ['episode', 'stuck', 'toast', 'data', 'away', 'subs', 'format'];
  function pick(up) {
    var kind = null, i, v;
    for (i = 0; i < ORDER.length && !kind; i++) if (up[ORDER[i]]) kind = ORDER[i];
    /* "Press Back again" answers a key too. Over a question it takes only the line: the buttons stay where they are. */
    if (up.back && !(kind && up[kind].ask && up[kind].ask.length)) kind = 'back';
    if (!kind) return null;
    v = up[kind];
    return { kind: kind, mark: v.mark || '', t: v.t, h: kind !== 'back' && up.back ? up.back.t : v.h || '', ask: v.ask || [], still: !!v.still, ms: v.ms || 0 };
  }
  /* The remote on a question: Left and Right choose (one button has nothing to choose), OK presses. Anything else, or the
   * remote on something that is not the question's, is not for it. `has`: the id with the focus. */
  function key(name, ask, has) {
    var at = ask.indexOf(has);
    if (at === -1) return null;
    if (name === 'Enter') return { press: has };
    if (ask.length > 1 && (name === 'Left' || name === 'Right')) return { focus: ask[Math.max(0, Math.min(ask.length - 1, at + (name === 'Right' ? 1 : -1)))] };
    return null;
  }
  var api = { pick: pick, key: key };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzMessages = api;
})(typeof window !== 'undefined' ? window : this);
