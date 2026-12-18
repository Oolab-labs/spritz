'use strict';

// What happened on a Cast connection just before the TV closed it.
//
// Measured on an LG webOS TV (2026-12-17): the TV closed Spritz's Cast socket about 3.5 s after six
// fresh connections, and each drop restarted the film. The log could only say that it closed. This
// keeps the last few messages each way, by namespace and type ONLY (payloads carry stream URLs with
// LAN tokens, so they never enter the trace), whether the socket ended cleanly or with an error, and
// how long the connection had been up, so one hardware run can tell a TV's goodbye from a missed
// keep-alive from a reset.

const KEEP = 8;

function shortNs(ns) {
  const s = String(ns || '');
  const m = /^urn:x-cast:com\.google\.cast\.(?:tp\.)?(.+)$/.exec(s);
  return m ? m[1] : s.slice(0, 40);
}

function summarise(data) {
  let msg = data;
  if (typeof data === 'string') { try { msg = JSON.parse(data); } catch (e) { return { type: '(unparsed)' }; } }
  if (!msg || typeof msg !== 'object') return { type: '(binary)' };
  const out = { type: typeof msg.type === 'string' ? msg.type.slice(0, 40) : '(none)' };
  if (msg.reasonCode != null) out.reasonCode = msg.reasonCode;
  if (typeof msg.reason === 'string') out.reason = msg.reason.slice(0, 40);
  return out;
}

// Attach to castv2's Client (the PlatformSender's `.client`) right after it connects.
function attach(socketClient, now = Date.now) {
  const startedAt = now();
  const last = [];
  const socket = { end: false, error: null };
  const push = (entry) => { last.push(entry); if (last.length > KEEP) last.shift(); };
  const at = () => now() - startedAt;

  if (socketClient && typeof socketClient.on === 'function') {
    socketClient.on('message', (src, _dst, ns, data) => push(Object.assign({ t: at(), dir: 'in', ns: shortNs(ns), from: String(src || '').slice(0, 40) }, summarise(data))));
  }
  if (socketClient && typeof socketClient.send === 'function') {
    const send = socketClient.send;
    socketClient.send = function (src, dst, ns, data) {
      try { push(Object.assign({ t: at(), dir: 'out', ns: shortNs(ns), to: String(dst || '').slice(0, 40) }, summarise(data))); } catch (e) {}
      return send.apply(this, arguments);
    };
  }
  const sock = socketClient && socketClient.socket;
  if (sock && typeof sock.on === 'function') {
    sock.on('end', () => { socket.end = true; });
    sock.on('error', (e) => { socket.error = String((e && (e.code || e.message)) || e).slice(0, 60); });
  }

  return {
    summary() {
      const lastIn = [...last].reverse().find((m) => m.dir === 'in');
      return {
        sinceConnectMs: at(),
        sinceLastInMs: lastIn ? at() - lastIn.t : null,
        socket: { end: socket.end, error: socket.error },
        last: last.slice(),
      };
    },
  };
}

// One line for the cast log.
function describe(trace) {
  if (!trace) return '';
  const how = trace.socket.error ? 'socket error ' + trace.socket.error : trace.socket.end ? 'clean end from the TV' : 'closed without an end or error';
  const msgs = trace.last.map((m) => (m.dir === 'in' ? '<' + m.from : '>' + m.to) + ' ' + m.ns + ':' + m.type +
    (m.reasonCode != null ? '(' + m.reasonCode + ')' : '') + ' @' + m.t + 'ms').join(', ');
  return ' — ' + how + ', ' + trace.sinceConnectMs + 'ms after connecting' +
    (trace.sinceLastInMs != null ? ', ' + trace.sinceLastInMs + 'ms after the TV last spoke' : '') +
    '; last messages: ' + (msgs || 'none');
}

module.exports = { attach, describe, KEEP };
