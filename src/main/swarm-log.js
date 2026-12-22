'use strict';
// Why is a download slow? For the SPRITZ_DEBUG log: every ten seconds, how fast data comes in against what the film
// needs, what goes out to others, and what each person connected is doing; and a summary when the torrent is closed.
//
// Written after 2026-12-22: with two people connected a film arrived in bursts with half-minute gaps, and the log could not
// say whether they were slow, had stopped, or were holding back from someone who uploads little. In BitTorrent a person who
// is still downloading sends first to those who send to them; one who has everything mostly does not care.
//
// A letter per person. Never an address, a client's name or a film's title.
const EVERY = 10000, EVERY_COMPLETE = 60000, MOST_PEOPLE = 8;
const SILENT = 10000; // a block arrives whole, so someone sending 2 KB/s is seen to give something every 8 s
const TICK_MOST = 2000; // called once a second; more than this and the Mac was asleep, or no file was chosen

const rate = (f) => (typeof f === 'function' ? f() : f) || 0;
const kb = (n) => Math.round(n / 1024) + ' KB/s';
const mb = (n) => ((n || 0) / 1048576).toFixed(1) + ' MB';
const clock = (ms) => { const s = Math.round(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const letter = (n) => (n < 26 ? '' : letter(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + n % 26);

// Asked of the pieces themselves. WebTorrent's isSeeder stays true for people whose list of pieces came a moment after the
// file list, and its amInterested looks at the whole torrent: someone with only the next episode would seem to hold back.
function hasAll(torrent, wire) {
  const n = torrent.pieces.length;
  for (let i = 0; i < n; i++) if (!wire.peerPieces.get(i)) return false;
  return n > 0;
}
function hasWhatWeNeed(torrent, wire, file) {
  for (let i = file._startPiece; i <= file._endPiece; i++) if (!torrent.bitfield.get(i) && wire.peerPieces.get(i)) return true;
  return false;
}

// What a person can be doing for us, best first; two connections to one person count as the better of the two. When the
// download is too slow, the first of these that anybody is doing says what the matter is.
const STATES = ['sending', 'not answering', 'holding back', 'not asked', 'without what we need'];
const MATTER = { 'sending': 'sending too slowly', 'without what we need': 'nobody has what we need' };

module.exports = function createSwarmLog(log, now = Date.now) {
  let run = null; // the torrent being followed
  // From the moment it is added, so that everyone found is counted.
  function follow(torrent) {
    if (run && run.torrent === torrent) return;
    const mine = run = { torrent, from: now(), last: null, wrote: null, sent: 0, wires: new WeakMap(), known: new Map(), people: [], found: new Set(), unknown: 0, slow: new Map() };
    if (!torrent.on) return;
    torrent.on('peer', (address) => { mine.found.add(String(address)); });
    torrent.on('wire', (wire) => { if (run === mine) personOf(wire); }); // one who has everything too hangs up at once, but was reached
  }
  // Many clients take a new id for every connection, so people are also known by their address. Those who come to us have
  // another port each time: two behind one router then count as one.
  function personOf(wire) {
    const seen = run.wires.get(wire);
    if (seen) return seen.person;
    const incoming = /incoming/i.test(wire.type || ''), keys = [wire.peerId, wire.remoteAddress && (incoming ? wire.remoteAddress : wire.remoteAddress + ':' + wire.remotePort)].filter(Boolean);
    let p = keys.map((k) => run.known.get(k)).find(Boolean);
    if (!p) run.people.push(p = { name: letter(run.people.length), dialled: false, gave: 0, got: 0, gaveAt: -Infinity, held: false, unchoked: false, whole: false, state: null, for: 0, at: null });
    if (!incoming) p.dialled = true;
    for (const k of keys) run.known.set(k, p);
    run.wires.set(wire, { person: p, gave: 0, got: 0 });
    return p;
  }
  function doing(torrent, wire, file, p, t) {
    if (!hasWhatWeNeed(torrent, wire, file)) return 'without what we need';
    if (wire.peerChoking) return 'holding back';
    if (t - p.gaveAt < SILENT) return 'sending';
    return wire.requests && wire.requests.length ? 'not answering' : 'not asked';
  }
  function reached(r) {
    const dialled = r.people.filter((p) => p.dialled).length, came = r.people.length - dialled;
    return 'reached ' + dialled + ' of ' + Math.max(r.found.size, dialled) + ' found' + (came ? ', ' + came + ' more came to us' : '');
  }

  // Once a second. `file`: the one chosen. `need`: bytes a second it plays at, 0 while its length is not known. `complete`:
  // it is all here.
  function tick(torrent, { file, need = 0, complete = false }) {
    follow(torrent);
    const t = now(), before = run.last, passed = before === null ? 0 : Math.min(TICK_MOST, Math.max(0, t - before)), here = new Map(); run.last = t;
    for (const wire of torrent.wires || []) {
      const p = personOf(wire), count = run.wires.get(wire), gave = wire.downloaded || 0;
      // The library counts a block as uploaded when it is queued. Someone slow who asks for a lot would seem to have it all.
      const got = Math.max(count.got, (wire.uploaded || 0) - ((wire._readableState && wire._readableState.buffered) || 0));
      if (gave > count.gave) p.gaveAt = t;
      p.gave += gave - count.gave; p.got += got - count.got; count.gave = gave; count.got = got;
      p.whole = p.whole || hasAll(torrent, wire); p.unchoked = p.unchoked || !wire.peerChoking;
      const h = here.get(p) || { p, state: STATES.at(-1), in: 0, asksUs: false, served: false }, state = complete ? STATES.at(-1) : doing(torrent, wire, file, p, t); // complete: they may be sending the next episode
      if (STATES.indexOf(state) < STATES.indexOf(h.state)) h.state = state;
      h.in += rate(wire.downloadSpeed);
      h.asksUs = h.asksUs || !!wire.peerInterested; h.served = h.served || (!!wire.peerInterested && !wire.amChoking);
      here.set(p, h);
    }
    const people = [...here.values()], count = (state) => people.filter((h) => h.state === state).length;
    for (const { p, state } of people) {
      if (state !== p.state || p.at !== before) { p.state = state; p.for = 0; } else p.for += passed;
      p.at = t;
      // Every connection starts that way, so not until it has gone on for a while, or follows better times.
      if (state === 'holding back' && (p.unchoked || p.for >= SILENT)) p.held = true;
    }
    const down = rate(torrent.downloadSpeed), unknown = !complete && !(need > 0), short = !complete && need > 0 && down < need;
    if (unknown) run.unknown += passed;
    if (short) { const matter = people.length ? STATES.find(count) : 'nobody connected'; run.slow.set(matter, (run.slow.get(matter) || 0) + passed); }
    if (run.wrote !== null && t - run.wrote < (complete ? EVERY_COMPLETE : EVERY)) return;
    const sent = run.people.reduce((n, p) => n + p.got, 0), out = run.wrote === null ? 0 : (sent - run.sent) / ((t - run.wrote) / 1000);
    run.wrote = t; run.sent = sent;
    log('swarm: in ' + kb(down) + (complete ? ' (the file is complete)' : need > 0 ? ' of ' + kb(need) + ' needed' : '') + ', out ' + kb(out) +
      ' | connected ' + people.length + ', ' + reached(run) + (complete ? '' : ' | ' + STATES.map((s) => s + ' ' + count(s)).join(', ')) +
      ' | want data from us ' + people.filter((h) => h.asksUs).length + ', served ' + people.filter((h) => h.served).length +
      ' | so far in ' + mb(torrent.received) + ', out ' + mb(sent));
    if (!short && !unknown) return;
    for (const h of people.slice(0, MOST_PEOPLE)) {
      log('swarm:   ' + h.p.name + (h.p.whole ? ' has it all' : ' lacks some or all of it') + ', ' + h.state + (h.state === 'sending' ? ' ' + kb(h.in) : '') + ' for ' + clock(h.p.for) +
        ', gave us ' + mb(h.p.gave) + ', got ' + mb(h.p.got) + ' from us');
    }
    if (people.length > MOST_PEOPLE) log('swarm:   and ' + (people.length - MOST_PEOPLE) + ' more');
  }

  // Before the torrent is destroyed. Says nothing about one that was never watched.
  function end(torrent) {
    const r = run;
    if (!r || r.torrent !== torrent) return;
    run = null;
    if (r.wrote === null) return;
    const total = [...r.slow.values()].reduce((a, b) => a + b, 0), held = r.people.filter((p) => p.held);
    log('swarm total: ' + clock(r.last - r.from) + ' open, in ' + mb(torrent.received) + ', out ' + mb(r.people.reduce((n, p) => n + p.got, 0)) + ' | ' + reached(r) +
      ' | slower than the film for ' + clock(total) + (total ? ': ' + ['nobody connected', ...STATES.slice(1), 'sending'].filter((m) => r.slow.has(m)).map((m) => (MATTER[m] || m) + ' ' + clock(r.slow.get(m))).join(', ') : '') +
      (r.unknown ? ', not started for ' + clock(r.unknown) : '') +
      ' | held back at some point: ' + held.filter((p) => !p.whole).length + ' with part of it, ' + held.filter((p) => p.whole).length + ' with it all');
  }
  return { follow, tick, end };
};
