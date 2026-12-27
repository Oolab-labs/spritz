'use strict';

// Spritz as a program Windows can OFFER for magnet links.
//
// Electron's setAsDefaultProtocolClient writes one thing: the "open" command under HKCU\Software\Classes\magnet.
// Windows obeys that only while nobody has chosen a program for magnet links. Once a torrent program has been
// chosen (Settings > Default apps, or that program's own installer), Windows follows the choice, and the list
// it lets the person choose from holds only programs that have declared themselves:
//   HKCU\Software\RegisteredApplications            "Spritz" -> where the declaration is
//   HKCU\Software\Spritz\Capabilities               its name and description
//   HKCU\Software\Spritz\Capabilities\URLAssociations   "magnet" -> the class below
//   HKCU\Software\Classes\Spritz.magnet             a class of Spritz's own, with the command that opens a link
// Without them Spritz was missing from that list, and there was no way to give it magnet links.
// All of it is under the person's own keys: no administrator, and nothing another program reads as its own.
// Windows does not let a program make itself the choice (the choice is signed); the person makes it, in Settings.
//
// Written at start, by one run of reg.exe, and only when it is missing or what would be written has changed (a new
// place for the program, a new version of this file). The uninstaller removes it (build/installer.nsh).
const crypto = require('crypto');
const path = require('path');

const APP = 'Spritz';
const CLASS = 'Spritz.magnet';
const DESCRIPTION = 'Plays films, links and torrents, and sends them to a TV';

// A value inside a .reg file's quotes.
const q = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
// A program and its arguments as one command line, each part in quotes.
const commandLine = (parts) => parts.map((p) => '"' + String(p).replace(/"/g, '') + '"').join(' ');

// exe: the program. args: what comes before the link (the app's folder when started from a checkout).
function regFile({ exe, args = [] }) {
  const open = commandLine([exe, ...args, '%1']);
  return [
    'Windows Registry Editor Version 5.00',
    '',
    '[HKEY_CURRENT_USER\\Software\\Classes\\' + CLASS + ']',
    '@="URL:Magnet link"',
    '"URL Protocol"=""',
    '',
    '[HKEY_CURRENT_USER\\Software\\Classes\\' + CLASS + '\\DefaultIcon]',
    '@="' + q(exe + ',0') + '"',
    '',
    '[HKEY_CURRENT_USER\\Software\\Classes\\' + CLASS + '\\shell\\open\\command]',
    '@="' + q(open) + '"',
    '',
    '[HKEY_CURRENT_USER\\Software\\' + APP + '\\Capabilities]',
    '"ApplicationName"="' + APP + '"',
    '"ApplicationDescription"="' + q(DESCRIPTION) + '"',
    '',
    '[HKEY_CURRENT_USER\\Software\\' + APP + '\\Capabilities\\URLAssociations]',
    '"magnet"="' + CLASS + '"',
    '',
    '[HKEY_CURRENT_USER\\Software\\RegisteredApplications]',
    '"' + APP + '"="Software\\\\' + APP + '\\\\Capabilities"',
    ''
  ].join('\r\n');
}

// The program and what comes before a link, for this process: as url-schemes.js works it out for the claim.
function programOf(proc) {
  const argv = proc.argv || [];
  const args = proc.defaultApp && argv.length >= 2 ? [path.win32.resolve(typeof proc.cwd === 'function' ? proc.cwd() : '', argv[1])] : [];
  return { exe: proc.execPath, args };
}

// Resolves to 'written', 'same' (nothing to do), 'not windows' or 'failed'. Never rejects: a start does not
// depend on it.
function ensureRegistered({ proc = process, userData, fs = require('fs'), execFile = require('child_process').execFile, tmpdir = require('os').tmpdir, log = () => {} } = {}) {
  return new Promise((resolve) => {
    if (proc.platform !== 'win32') return resolve('not windows');
    let text, mark, marker, file, known = false;
    try {
      text = regFile(programOf(proc));
      mark = crypto.createHash('sha256').update(text).digest('hex');
      marker = path.win32.join(userData, 'win-registration.json');
      try { known = JSON.parse(fs.readFileSync(marker, 'utf8')).mark === mark; } catch (e) { /* never written, or unreadable: write */ }
      file = path.win32.join(tmpdir(), 'spritz-registration-' + mark.slice(0, 12) + '.reg');
    } catch (e) { log('registration: ' + e.message); return resolve('failed'); }
    const reg = path.win32.join((proc.env && proc.env.SystemRoot) || 'C:\\Windows', 'System32', 'reg.exe');
    const write = () => {
      try { fs.writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')])); } // as regedit writes them
      catch (e) { log('registration: ' + e.message); return resolve('failed'); }
      execFile(reg, ['import', file], { windowsHide: true, timeout: 15000 }, (err) => {
        try { fs.unlinkSync(file); } catch (e) { /* the temp folder's to clear */ }
        if (err) { log('registration: reg import failed: ' + err.message); return resolve('failed'); }
        try { fs.writeFileSync(marker, JSON.stringify({ mark })); } catch (e) { /* written again at the next start */ }
        resolve('written');
      });
    };
    if (!known) return write();
    // Written before, but the uninstaller takes it away and leaves the marker, and an update runs the old uninstaller:
    // the marker alone kept Spritz off the list for good. The uninstaller removes all of it together, so one key tells.
    execFile(reg, ['query', 'HKCU\\Software\\RegisteredApplications', '/v', APP], { windowsHide: true, timeout: 15000 }, (gone) => gone ? write() : resolve('same'));
  });
}

module.exports = { regFile, programOf, ensureRegistered, APP, CLASS };
