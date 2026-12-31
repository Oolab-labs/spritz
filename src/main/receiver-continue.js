'use strict';
// "Continue watching" on a TV's home screen (mockup tv-redesign/up-to-par `continue`; 2026-12-22): up to 8 titles played
// on that TV, the last one first, each by the rule of the "You stopped here" card (receiver-last.js choose()). With one
// title the TV shows that card, as before.
// The TV never names a film. Each title has an id that says nothing about it, always the same one on that TV, so what a TV
// still shows from before Spritz was restarted works too. The TV sends one back, and request() says what that means.
const crypto = require('crypto');
const { titleOf } = require('./receiver-last');
const { pickOffered } = require('./receiver-ready-episodes');
const { split } = require('../renderer/episode-key');

const MAX_SHOWN = 8;
const WAIT_MS = 5000; // for one title: a last resort, its own checks are shorter
const SLOW_MS = 1000; // a disk that took this long over one title is not asked about the others
const LISTS_MAX = 256 * 1024; // the episode lists of one offer together; a title past that has no Episodes button
// How long the list waits for the first film's picture. It used to wait until the picture was made: a quarter of a
// second for most films, over a second for a 4K one, up to 8 s on a slow disk, and a TV that had just stopped a film
// said "Ready to play" before the list came. This is long enough for a picture that is already made to go inside the
// list, where a TV app from before `lastframe` looks for it. See test/tv-list-does-not-wait-for-picture.test.js.
const PICTURE_WAIT_MS = 300;

// The disk a film is on. Every check of one that hangs holds one of the few threads all file reads share, the ones that
// feed the TV included.
const diskOf = (key) => require('./local-path').diskOf(split(key).src);

// store: receiver-last's. choose(entry, slow) -> its choice or null; slow: the film's disk is known not to answer.
// episodes(key, pack) -> receiver-ready-episodes' offer or null. picture({ file, sec }) -> a JPEG data URL or null.
// still({ file, sec }) -> the big picture of that spot as bytes, or null; optional (no big pictures without it).
// over(key): that film is known to be finished. gone(entry) -> its name when it has left this Mac, else null.
// newest(choice): told the first title of every offer.
// awake(entry): resolves once that film's disk answers. again(receiverId): make it a new offer.
function create({ store, choose, episodes, picture, still, over, gone, newest = () => {}, awake = () => new Promise(() => {}), again = () => {}, waitMs = WAIT_MS, slowMs = SLOW_MS, pictureWaitMs = PICTURE_WAIT_MS }) {
  const offers = new Map(); // receiverId -> what it was offered last: [{ id, entry, choice, episodes }]
  const asked = new Map(); // receiverId -> how often an offer was asked for
  const waking = new Map(); // disk -> until it answers: one check at a time, for the reason above
  const second = new Set(); // TVs whose next offer is the one made because a disk woke up
  const owed = new WeakSet(); // offers whose first title's picture was not ready in time: it follows, as the others' do

  const idOf = (receiverId, entry) => crypto.createHash('sha256').update(receiverId + '\n' + titleOf(entry)).digest('hex').slice(0, 16);

  // One title, or null: it can't be offered now, or said nothing for too long.
  async function look(entry, slow) {
    let timer = null;
    const late = new Promise((r) => { timer = setTimeout(r, waitMs, null); });
    const found = (async () => {
      const choice = await choose(entry, slow);
      return choice && { entry, choice, episodes: choice.slow ? null : await episodes(choice.key, entry.pack) };
    })().catch(() => null);
    return Promise.race([found, late]).finally(() => clearTimeout(timer));
  }

  // One after the other, so a disk that hangs is met once.
  async function titlesFor(receiverId, entries) {
    const titles = [], stuck = new Map();
    let room = LISTS_MAX;
    for (const entry of entries) {
      if (titles.length === MAX_SHOWN) break;
      const disk = diskOf(entry.key), began = Date.now(), t = await look(entry, stuck.has(disk));
      if (Date.now() - began > slowMs) stuck.set(disk, entry);
      if (!t) continue;
      if (t.episodes && (room -= JSON.stringify(t.episodes.list).length) < 0) t.episodes = null;
      titles.push(Object.assign(t, { id: idOf(receiverId, entry) }));
    }
    return { titles, stuck };
  }

  // An offer cut short by a disk that was asleep is made once more when it answers, unless a newer one was asked for.
  function whenAwake(receiverId, turn, stuck) {
    for (const [disk, entry] of stuck) if (!waking.has(disk)) waking.set(disk, Promise.resolve().then(() => awake(entry)).catch(() => {}).then(() => { waking.delete(disk); }));
    Promise.all([...stuck.keys()].map((d) => waking.get(d))).then(() => {
      if (asked.get(receiverId) !== turn) return;
      second.add(receiverId); again(receiverId);
    }).catch(() => {});
  }

  const pictureOf = async (t) => { try { return t.choice.still ? await picture(t.choice.still) : null; } catch (e) { return null; } };

  // The first title's picture if it comes within the wait; undefined when it is still being made.
  function soon(t) {
    let timer = null;
    const waited = new Promise((r) => { timer = setTimeout(r, pictureWaitMs, undefined); });
    return Promise.race([pictureOf(t), waited]).finally(() => clearTimeout(timer));
  }

  // What to send this TV (protocol `lastwatched`): the first title with its picture if that is ready, the others after it;
  // null for none.
  // all: false for the last title only. undefined: a newer offer was asked for meanwhile, and that one is sent.
  async function offer(receiverId, all) {
    const turn = (asked.get(receiverId) || 0) + 1, last = second.delete(receiverId);
    asked.set(receiverId, turn);
    const played = store.list(receiverId), { titles, stuck } = await titlesFor(receiverId, all ? played : played.slice(0, 1));
    if (titles.length) newest(titles[0].choice);
    const frame = titles.length ? await soon(titles[0]) : null;
    if (asked.get(receiverId) !== turn) return undefined;
    offers.set(receiverId, titles);
    if (frame === undefined) owed.add(titles);
    if (stuck.size && !last) whenAwake(receiverId, turn, stuck);
    const line = (t) => Object.assign({ id: t.id }, t.choice.offer, t.episodes ? { episodes: t.episodes.list } : {});
    return titles.length ? Object.assign(line(titles[0]), frame ? { frame } : {}, titles.length > 1 ? { more: titles.slice(1).map(line) } : {}) : null;
  }

  // The pictures that did not go with the offer, one at a time once it has gone: the first title's if it was not ready
  // (the maker hands back the one it is already making), then the others'. send(id, frame), false when the TV can't take it.
  async function pictures(receiverId, send) {
    const titles = offers.get(receiverId) || [];
    for (const t of owed.has(titles) ? titles : titles.slice(1)) {
      const frame = await pictureOf(t);
      if (offers.get(receiverId) !== titles || (frame && !send(t.id, frame))) return;
    }
  }

  // The big pictures for the home screen, after the small ones: the first title's, then the others' in row order, one
  // at a time. Only of a file on this Mac at a place somebody stopped at: a torrent or a link has no `still`, and an
  // episode not yet begun ("Up next") keeps a plain home. send(id, bytes): false when the TV can't take it.
  async function stills(receiverId, send) {
    if (typeof still !== 'function') return;
    const titles = offers.get(receiverId) || [];
    for (const t of titles) {
      if (!t.choice.still || t.choice.next) continue;
      let bytes = null;
      try { bytes = await still(t.choice.still); } catch (e) { bytes = null; }
      if (offers.get(receiverId) !== titles) return;   // a newer list was made meanwhile: its own round follows
      if (bytes && !send(t.id, bytes)) return;
    }
  }

  // What the TV asked for, checked again now: { key, title, resume } to open, { refused: reason }, or neither when a new
  // offer is the whole answer ({ gone }: with the name of the film that has left this Mac).
  async function request(receiverId, { id, from, play } = {}) {
    // Try again on the TV's "Can't play" (2026-12-31): the film this TV last had from this Mac, which is noted as it is
    // sent there. Not `choose`: that film may have no place worth offering (it failed in its first seconds), and it
    // must be that film, not the episode after it. Not the list either: the TV may never have been offered this film.
    if (from === 'again') {
      const last = store.get(receiverId);
      if (!last) return { refused: 'changed' };
      if (await gone(last).catch(() => null)) return { refused: 'gone' };
      return { key: last.key, title: titleOf(last), resume: true };
    }
    const titles = offers.get(receiverId) || [];
    const t = id === undefined ? titles[0] : titles.find((x) => x.id === id);
    const entry = t || id !== undefined ? store.list(receiverId).find((e) => idOf(receiverId, e) === (t ? t.id : id)) : store.get(receiverId);
    if (!entry) return id === undefined ? {} : { refused: 'changed' };
    if (from === 'remove') { store.remove(receiverId, entry); return {}; }
    const c = await choose(entry, false).catch(() => null);
    if (!c) {
      const name = await gone(entry).catch(() => null);
      return id === undefined ? { gone: name } : { refused: name ? 'gone' : 'changed' };
    }
    if (from !== 'episode') return { key: c.key, title: c.offer.title, resume: c.next || from === 'resume' };
    // A row of the list it was offered: that file, at its saved spot if it has one and isn't over.
    const pick = pickOffered(t && t.episodes, c.key, play);
    return pick ? { key: pick.key, title: pick.title, resume: !over(pick.key) } : { refused: 'changed' };
  }

  function forget(receiverId) {
    offers.delete(receiverId);
    asked.set(receiverId, (asked.get(receiverId) || 0) + 1); // an offer still being put together is dropped too
  }

  return { offer, pictures, stills, request, forget };
}

module.exports = { create, MAX_SHOWN, LISTS_MAX };
