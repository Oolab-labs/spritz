(function (root) {
  'use strict';
  // What a Spritz TV asked this Mac to play and is waiting for (scope 2026-12-21): Resume, a row of Episodes, CH+ / CH−,
  // Up next. The film arriving on the TV is the answer; anything else has to be said, or the TV waits on a timer.
  // One at a time: a newer request replaces an older one, which the TV has stopped waiting for. `req` is the TV's number
  // for it, carried back so a late answer cannot be taken for a newer one (absent from an older TV).
  // While it lasts, "working" is repeated: a TV that hears nothing for long takes this Mac to be gone.
  const REPEAT_MS = 20000;
  function create(send, timer) {
    const T = timer || { every: (f) => { const t = setInterval(f, REPEAT_MS); if (t && t.unref) t.unref(); return t; }, clear: (t) => clearInterval(t) };
    let cur = null, sent = null, beat = null;
    const say = (id, request, req, fields) => send(id, Object.assign({ request }, req === undefined ? {} : { req }, fields));
    const working = () => say(cur.receiverId, cur.request, cur.req, { state: 'working', stage: cur.stage });
    const set = (next) => { cur = next; if (beat !== null) T.clear(beat); beat = cur ? T.every(() => { if (cur) working(); }) : null; };
    return {
      begin(receiverId, request, req) { sent = null; set({ receiverId, request, req, stage: 'opening' }); working(); },
      // The film is open here and a stream for `receiverId` is being prepared. For another TV, the first is not served.
      // Returns the TV's number, which goes with the film: a TV that has cancelled turns it away.
      preparing(receiverId) {
        if (!cur) return;
        if (cur.receiverId !== receiverId) { this.end('replaced'); return; }
        cur.stage = 'preparing'; working();
        return cur.req;
      },
      refuse(receiverId, request, reason, req) { say(receiverId, request, req, { state: 'refused', reason }); },
      end(reason) { const c = cur; set(null); if (c) say(c.receiverId, c.request, c.req, { state: 'failed', reason }); },
      done() { sent = cur; set(null); }, // the film was sent, or the TV itself stopped it
      // Cancel on the TV: how far request `req` had got ('opening', 'preparing', or 'sent' when the two crossed), or null when
      // it is not the latest. Nothing is said about it: the TV has moved on.
      cancel(receiverId, req) {
        const c = cur || sent;
        if (!c || req === undefined || c.receiverId !== receiverId || c.req !== req) return null;
        const at = cur ? c.stage : 'sent';
        sent = null; set(null);
        return at;
      }
    };
  }
  // "Haunted.Hotel.S02E05.1080p" and "Haunted Hotel · S02E04" are one show. A name without an episode number, or an
  // episode number without a name, says nothing about the show.
  function showName(title) {
    const m = /^(.*?)(?<![a-z\d])s\d{1,2}[\s._-]*e\d{1,3}(?!\d)/i.exec(String(title || ''));
    return m ? m[1].toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() : '';
  }
  function sameShow(a, b) { const n = showName(a); return !!n && n === showName(b); }
  const api = { create, sameShow };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SpritzTvRequest = api;
})(typeof window !== 'undefined' ? window : this);
