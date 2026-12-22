'use strict';
// "Continue watching" on a TV's home screen (mockup tv-redesign/up-to-par `continue`; 2026-12-22): up to 8 titles played
// on that TV, the last one first, each by the rule of the "You stopped here" card (receiver-last.js choose()). With one
// title the TV shows that card, as before.
// The TV never names a film. Each title has an id that says nothing about it, kept while the app runs so the TV knows it
// again in the next offer. The TV sends one back, and request() says what that means.
const crypto = require('crypto');
const { titleOf } = require('./receiver-last');
const { pickOffered } = require('./receiver-ready-episodes');
const { split } = require('../renderer/episode-key');

const MAX_SHOWN = 8;
const WAIT_MS = 5000; // for one title: a last resort, its own checks are shorter
const SLOW_MS = 1000; // a disk that took this long over one title is not asked about the others
const LISTS_MAX = 256 * 1024; // the episode lists of one offer together; a title past that has no Episodes button

// The disk a film is on. Every check of one that hangs holds one of the few threads all file reads share, the ones that
// feed the TV included.
const diskOf = (key) => (/^\/Volumes\/[^/]+/.exec(split(key).src) || ['/'])[0];

// store: receiver-last's. choose(entry, slow) -> its choice or null; slow: the film's disk is known not to answer.
// episodes(key, pack) -> receiver-ready-episodes' offer or null. picture({ file, sec }) -> a JPEG data URL or null.
// over(key): that film is known to be finished. gone(entry) -> its name when it has left this Mac, else null.
// newest(choice): told the first title of every offer.
function create({ store, choose, episodes, picture, over, gone, newest = () => {}, waitMs = WAIT_MS, slowMs = SLOW_MS }) {
  const ids = new Map(); // receiverId -> Map(title -> id)
  const offers = new Map(); // receiverId -> what it was offered last: [{ id, entry, choice, episodes }]
  const asked = new Map(); // receiverId -> how often an offer was asked for

  function idOf(receiverId, entry) {
    if (!ids.has(receiverId)) ids.set(receiverId, new Map());
    const mine = ids.get(receiverId), title = titleOf(entry);
    if (!mine.has(title)) mine.set(title, crypto.randomBytes(8).toString('hex'));
    return mine.get(title);
  }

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
    const titles = [], stuck = new Set();
    let room = LISTS_MAX;
    for (const entry of entries) {
      if (titles.length === MAX_SHOWN) break;
      const disk = diskOf(entry.key), began = Date.now(), t = await look(entry, stuck.has(disk));
      if (Date.now() - began > slowMs) stuck.add(disk);
      if (!t) continue;
      if (t.episodes && (room -= JSON.stringify(t.episodes.list).length) < 0) t.episodes = null;
      titles.push(Object.assign(t, { id: idOf(receiverId, entry) }));
    }
    return titles;
  }

  const pictureOf = async (t) => { try { return t.choice.still ? await picture(t.choice.still) : null; } catch (e) { return null; } };

  // What to send this TV (protocol `lastwatched`): the first title with its picture, the others after it; null for none.
  // all: false for the last title only. undefined: a newer offer was asked for meanwhile, and that one is sent.
  async function offer(receiverId, all) {
    const turn = (asked.get(receiverId) || 0) + 1;
    asked.set(receiverId, turn);
    const played = store.list(receiverId), titles = await titlesFor(receiverId, all ? played : played.slice(0, 1));
    if (titles.length) newest(titles[0].choice);
    const frame = titles.length ? await pictureOf(titles[0]) : null;
    if (asked.get(receiverId) !== turn) return undefined;
    offers.set(receiverId, titles);
    const line = (t) => Object.assign({ id: t.id }, t.choice.offer, t.episodes ? { episodes: t.episodes.list } : {});
    return titles.length ? Object.assign(line(titles[0]), frame ? { frame } : {}, titles.length > 1 ? { more: titles.slice(1).map(line) } : {}) : null;
  }

  // The other titles' pictures, one at a time once the offer has gone: send(id, frame), false when the TV can't take it.
  async function pictures(receiverId, send) {
    const titles = offers.get(receiverId) || [];
    for (const t of titles.slice(1)) {
      const frame = await pictureOf(t);
      if (offers.get(receiverId) !== titles || (frame && !send(t.id, frame))) return;
    }
  }

  // What the TV asked for, checked again now: { key, title, resume } to open, { refused: reason }, or neither when a new
  // offer is the whole answer ({ gone }: with the name of the film that has left this Mac).
  async function request(receiverId, { id, from, play } = {}) {
    const titles = offers.get(receiverId) || [], row = id !== undefined && titles.length > 1;
    const t = id === undefined ? titles[0] : titles.find((x) => x.id === id);
    const entry = t ? store.list(receiverId).find((e) => titleOf(e) === titleOf(t.entry)) : id === undefined ? store.get(receiverId) : null;
    if (!entry) return id === undefined ? {} : { refused: 'changed' };
    if (from === 'remove') { store.remove(receiverId, entry); return {}; }
    const c = await choose(entry, false).catch(() => null);
    if (!c) {
      const name = await gone(entry).catch(() => null);
      return row ? { refused: name ? 'gone' : 'changed' } : { gone: name };
    }
    if (from !== 'episode') return { key: c.key, title: c.offer.title, resume: c.next || from === 'resume' };
    // A row of the list it was offered: that file, at its saved spot if it has one and isn't over.
    const pick = pickOffered(t && t.episodes, c.key, play);
    return pick ? { key: pick.key, title: pick.title, resume: !over(pick.key) } : { refused: 'changed' };
  }

  function forget(receiverId) {
    ids.delete(receiverId); offers.delete(receiverId);
    asked.set(receiverId, (asked.get(receiverId) || 0) + 1); // an offer still being put together is dropped too
  }

  return { offer, pictures, request, forget };
}

module.exports = { create, MAX_SHOWN, LISTS_MAX };
