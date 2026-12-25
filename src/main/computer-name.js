'use strict';
// The Mac's Computer Name as System Settings shows it ("Kenny's MacBook Pro"), for the Spritz TV app to name the
// Mac it is connected to (decided 2026-12-15). os.hostname() gives "MacBook-Pro.local", which reads like a
// machine id. The name often carries a person's name, so callers send it only to an authenticated TV.
//
// On Windows the computer's name is what os.hostname() gives ("DESKTOP-4F2K9QJ", or the name its owner gave
// it), and no program is started to ask: scutil is the Mac's, and "/usr/sbin/scutil" there would be looked
// for on the drive Spritz was started from. `platform` is a parameter so that each system's way can be
// tested on the other.
const MAX = 64;

function clean(s) {
  return String(s || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX).trim();
}

function computerName({ execFile = require('child_process').execFile, hostname = require('os').hostname, platform = process.platform } = {}) {
  const fallback = () => clean(String(hostname() || '').replace(/\.local$/, ''));
  if (platform === 'win32') return Promise.resolve(fallback());
  return new Promise((resolve) => {
    try {
      execFile('/usr/sbin/scutil', ['--get', 'ComputerName'], { timeout: 2000 }, (err, stdout) => {
        const name = err ? '' : clean(stdout);
        resolve(name || fallback());
      });
    } catch (e) { resolve(fallback()); }
  });
}

module.exports = { computerName, MAX };
