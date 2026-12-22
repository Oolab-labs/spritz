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

const rate = (f) => (typeof f === 'function' ? f() : f) || 0;
const kb = (n) => Math.round(n / 1024) + ' KB/s';
const mb = (n) => ((n || 0) / 1048576).toFixed(1) + ' MB';
const clock = (ms) => { const s = Math.round(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const letter = (n) => (n < 26 ? '' : letter(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + n % 26);

// What one person is doing for us right now.
function doing(wire) {
  if (rate(wire.downloadSpeed) > 0) return 'sending';
  if (!wire.amInterested) return 'has nothing we need';
  if (wire.peerChoking) return 'holding back';
  return wire.requests && wire.requests.length ? 'not answering' : 'not asked';
}

module.exports = function createSwarmLog(log, now = Date.now) {
  let run = null; // the torrent being followed
  // From the moment it is added, so that everyone found is counted.
  function follow(torrent) {
    if (run && run.torrent === torrent) return;
    const mine = run = { torrent, from: now(), last: now(), wrote: null, people: new Map(), found: new Set(), short: { nobody: 0, held: 0, silent: 0, slow: 0 } };
    if (torrent.on) torrent.on('peer', (address) => { mine.found.add(String(address)); });
  }
  // Someone who drops and comes back is the same person, with what they gave before.
  function personOf(wire, t) {
    const id = wire.peerId || wire;
    let p = run.people.get(id);
    if (!p) run.people.set(id, p = { name: letter(run.people.size), wire: null, gave: 0, got: 0, gaveBefore: 0, gotBefore: 0, held: 0, state: null, since: t, came: /incoming/i.test(wire.type || '') });
    if (p.wire !== wire) { p.wire = wire; p.gaveBefore = p.gave; p.gotBefore = p.got; p.state = null; }
    return p;
  }
  function reached(r) {
    const people = [...r.people.values()];
    return 'reached ' + people.length + ' of ' + Math.max(r.found.size, people.length) + ' found, ' + people.filter((p) => p.came).length + ' came to us';
  }

  // Once a second. `need`: bytes a second the film plays at, 0 when not known. `complete`: the chosen file is all here.
  function tick(torrent, { need = 0, complete = false } = {}) {
    follow(torrent);
    const t = now(), passed = Math.max(0, t - run.last); run.last = t;
    const people = (torrent.wires || []).map((wire) => {
      const p = personOf(wire, t), state = doing(wire);
      if (state === 'holding back' && !complete) p.held += passed;
      if (state !== p.state) { p.state = state; p.since = t; }
      return Object.assign(p, { whole: !!wire.isSeeder, rate: rate(wire.downloadSpeed), gave: p.gaveBefore + (wire.downloaded || 0), got: p.gotBefore + (wire.uploaded || 0),
        asksUs: !!wire.peerInterested, served: !!wire.peerInterested && !wire.amChoking });
    });
    const count = (state) => people.filter((p) => p.state === state).length;
    const down = rate(torrent.downloadSpeed), short = !complete && need > 0 && down < need;
    if (short) run.short[!people.length ? 'nobody' : count('sending') ? 'slow' : count('holding back') ? 'held' : 'silent'] += passed;
    if (run.wrote !== null && t - run.wrote < (complete ? EVERY_COMPLETE : EVERY)) return;
    run.wrote = t;
    log('swarm: in ' + kb(down) + (complete ? ' (the file is complete)' : need > 0 ? ' of ' + kb(need) + ' needed' : '') + ', out ' + kb(rate(torrent.uploadSpeed)) +
      ' | connected ' + people.length + ', ' + reached(run) +
      ' | sending ' + count('sending') + ', holding back ' + count('holding back') + ', not answering ' + count('not answering') + ', not asked ' + count('not asked') + ', nothing we need ' + count('has nothing we need') +
      ' | want data from us ' + people.filter((p) => p.asksUs).length + ', served ' + people.filter((p) => p.served).length +
      ' | so far in ' + mb(torrent.received) + ', out ' + mb(torrent.uploaded));
    if (!short) return;
    for (const p of people.slice(0, MOST_PEOPLE)) {
      log('swarm:   ' + p.name + ' ' + (p.whole ? 'has it all' : 'is still downloading') + ', ' + p.state + (p.state === 'sending' ? ' ' + kb(p.rate) : '') + ' for ' + clock(t - p.since) +
        ', gave us ' + mb(p.gave) + ', got ' + mb(p.got) + ' from us');
    }
    if (people.length > MOST_PEOPLE) log('swarm:   and ' + (people.length - MOST_PEOPLE) + ' more');
  }

  // Before the torrent is destroyed. Says nothing about one that was never watched.
  function end(torrent) {
    const r = run;
    if (!r || r.torrent !== torrent) return;
    run = null;
    if (r.wrote === null) return;
    const s = r.short, total = s.nobody + s.held + s.silent + s.slow, held = [...r.people.values()].filter((p) => p.held >= 1000);
    log('swarm total: ' + clock(r.last - r.from) + ' open, in ' + mb(torrent.received) + ', out ' + mb(torrent.uploaded) + ' | ' + reached(r) +
      ' | slower than the film for ' + clock(total) + (total ? ': nobody connected ' + clock(s.nobody) + ', all holding back ' + clock(s.held) + ', nobody answering ' + clock(s.silent) + ', sending too slowly ' + clock(s.slow) : '') +
      ' | held back at some point: ' + held.filter((p) => !p.whole).length + ' still downloading, ' + held.filter((p) => p.whole).length + ' with it all');
  }
  return { follow, tick, end };
};
