'use strict';
// Repairs what an HTTP tracker answers before bittorrent-tracker 11.2.3 reads it.
//
// A tracker may list people as bytes packed together, or one by one with an address each. The library reads the second
// kind's addresses as bytes and writes them out as "49,48,46,49:6881" for 10.1.2.3:6881, so nobody on such a list was
// ever reached. The tracker's own id, which it wants back, was lost the same way. Found by necronehru (#43).
const net = require('net');

const text = (v) => (typeof v === 'string' ? v : ArrayBuffer.isView(v) ? Buffer.from(v).toString('latin1') : null);

// One entry with its address as text, IPv6 in brackets; null when it names no address and port that can be dialled.
// Names are left out: a tracker's list should not make this computer look up whatever it likes.
function person(p) {
  if (!p || typeof p !== 'object' || !Number.isInteger(p.port) || p.port < 1 || p.port > 65535) return null;
  const ip = (text(p.ip) || '').replace(/^\[(.*)\]$/, '$1'), kind = net.isIP(ip);
  return kind ? { ...p, ip: kind === 6 ? '[' + ip + ']' : ip } : null;
}

function repaired(data) {
  const out = { ...data };
  for (const k of ['peers', 'peers6']) if (Array.isArray(out[k])) out[k] = out[k].map(person).filter(Boolean);
  if (ArrayBuffer.isView(out['tracker id'])) out['tracker id'] = text(out['tracker id']);
  return out;
}

const isHttp = (url) => { try { return /^https?:$/.test(new URL(url).protocol); } catch (e) { return false; } };
const done = new WeakSet();
// The library does not export its HTTP tracker, so its class is reached through the first one a client starts with.
function install(Client) {
  if (done.has(Client)) return;
  done.add(Client);
  const start = Client.prototype.start;
  Client.prototype.start = function (...args) {
    for (const tracker of this._trackers) {
      const proto = Object.getPrototypeOf(tracker);
      if (done.has(proto) || !isHttp(tracker.announceUrl)) continue;
      done.add(proto);
      const read = proto._onAnnounceResponse;
      proto._onAnnounceResponse = function (data) { return read.call(this, repaired(data)); };
    }
    return start.apply(this, args);
  };
}

// Without the repair torrents still play; some trackers' lists are then no use.
async function loadWebTorrent() {
  try { install((await import('bittorrent-tracker')).Client); } catch (e) { console.warn('[torrent] tracker replies are not repaired:', e); }
  return import('webtorrent');
}

module.exports = { loadWebTorrent, install, repaired };
