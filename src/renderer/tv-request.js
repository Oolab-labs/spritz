(function (root) {
  'use strict';
  // What a Spritz TV asked this Mac to play and is waiting for (scope 2026-12-21): Resume, a row of Episodes, CH+ / CH−,
  // Up next. The film arriving on the TV is the answer; anything else has to be said, or the TV waits on a timer.
  // One at a time: a newer request replaces an older one, which the TV has stopped waiting for.
  function create(send) {
    let cur = null;
    const say = (id, request, fields) => send(id, Object.assign({ request }, fields));
    return {
      begin(receiverId, request) { cur = { receiverId, request }; say(receiverId, request, { state: 'working', stage: 'opening' }); },
      // The film is open here and a stream for `receiverId` is being prepared. For another TV, the first is not served.
      preparing(receiverId) {
        if (!cur) return;
        if (cur.receiverId !== receiverId) { this.end('replaced'); return; }
        say(receiverId, cur.request, { state: 'working', stage: 'preparing' });
      },
      refuse(receiverId, request, reason) { say(receiverId, request, { state: 'refused', reason }); },
      end(reason) { const c = cur; cur = null; if (c) say(c.receiverId, c.request, { state: 'failed', reason }); },
      done() { cur = null; } // the film was sent, or the TV itself stopped it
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
