'use strict';
// A TV's hardware (MAC) address on Windows, read from the table the PC keeps of the machines it has
// talked to. A Wake-on-LAN packet is addressed to it (cast.js wake, which has the Mac's way inline).
//
//   macOS    /usr/sbin/arp -n 192.168.1.50
//            ? (192.168.1.50) at a8:23:fe:1:2:3 on en0 ifscope [ethernet]
//   Windows  arp -a 192.168.1.50
//            Interface: 192.168.1.23 --- 0x5
//              Internet Address      Physical Address      Type
//              192.168.1.50          a8-23-fe-01-02-03     dynamic
//            with dashes, under headings in the user's language, once for each adapter that knows the
//            address. "/usr/sbin/arp" does not exist there, so no TV was ever woken.
//
// The program is named by its full path. A bare name is looked for in the folder Spritz was started
// in before anywhere else (libuv, src/win/process.c search_path), and that is the folder of the film
// that was double-clicked: an "arp.exe" lying beside a downloaded film would be run.
//
// Nothing here asks which system it is on, so all of it can be tested on a Mac.
const path = require('path');

// What to run: { file, args, options } for child_process.execFile. `env`: where Windows is installed.
function windowsArp(host, env = process.env) {
  const windir = (env && (env.SystemRoot || env.windir)) || 'C:\\Windows';
  // The same two seconds the Mac's lookup gets. windowsHide: without it Windows puts a console window
  // on screen while arp runs.
  return { file: path.win32.join(windir, 'System32', 'arp.exe'), args: ['-a', host], options: { timeout: 2000, windowsHide: true } };
}

// The address in what it printed, with colons as wake() takes it ("a8:23:fe:01:02:03"), or null.
function macFromWindowsArp(out, host) {
  // The row for this address, not the first thing that looks like one: with no entry Windows prints
  // only a sentence, and a row for another address must never be taken for the TV's.
  const row = new RegExp('^\\s*' + String(host).replace(/[.\\]/g, '\\$&') + '\\s+([0-9a-f]{2}(?:-[0-9a-f]{2}){5})(?=\\s|$)', 'im').exec(String(out || ''));
  const mac = row ? row[1].replace(/-/g, ':').toLowerCase() : null;
  // All zeros is an address Windows has not learned yet, all ones is "everyone": neither is the TV.
  return mac && !/^(00(:00){5}|ff(:ff){5})$/.test(mac) ? mac : null;
}

module.exports = { windowsArp, macFromWindowsArp };
