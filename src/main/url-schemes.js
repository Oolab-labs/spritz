'use strict';

// The links Spritz asks the system to hand to it: its own spritz: links, and magnet: links.
//
// macOS: both schemes are declared in the app's Info.plist, and the two calls tell Launch Services at each
// start, as they always have.
//
// Windows has no such declaration (the installer writes none). There each call IS the registration: it writes
// the scheme's "open" command under HKCU\Software\Classes, over whatever was there.
//   spritz:  is Spritz's own. Written at every start, so it follows the app when it is updated or moved.
//   magnet:  belongs to whichever torrent program the person chose. Written at every start, it was taken away
//            from that program each time Spritz was opened, without a word. So it is written only where it
//            is nobody's. Where it is Spritz's already there is nothing to write, and where another program
//            has it, it is left with that program.
// Started from a checkout (`electron .`), the program is electron.exe and has to be told which app to start:
// registered without the app's path, a link opened a bare Electron.
const path = require('path');

// proc: the process (its platform, and for a checkout its program, arguments and folder).
// Returns what became of each scheme, for a log line or a test: true / false as Electron answered, or for
// magnet on Windows 'ours' (already Spritz's), 'taken' (it was nobody's) or 'left' (another program's).
function registerSchemes(app, proc = process) {
  if (proc.platform !== 'win32') {
    return { magnet: app.setAsDefaultProtocolClient('magnet'), spritz: app.setAsDefaultProtocolClient('spritz') };
  }
  const argv = proc.argv || [];
  const checkout = proc.defaultApp && argv.length >= 2
    ? [proc.execPath, [path.win32.resolve(typeof proc.cwd === 'function' ? proc.cwd() : '', argv[1])]] : [];
  const claim = (scheme) => app.setAsDefaultProtocolClient(scheme, ...checkout);
  const spritz = claim('spritz');
  // When in doubt it is left: an answer that cannot be read is not "nobody's".
  let magnet = 'left';
  try {
    if (app.isDefaultProtocolClient('magnet', ...checkout)) magnet = 'ours';
    else if (app.getApplicationNameForProtocol('magnet://') === '') magnet = claim('magnet') ? 'taken' : 'left';
  } catch (e) {}
  return { magnet, spritz };
}

module.exports = { registerSchemes };
