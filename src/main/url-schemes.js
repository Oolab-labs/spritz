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

// ---- Windows: who has magnet links, and giving them to Spritz when the person asks (Settings) ----

const checkoutOf = (proc) => {
  const argv = proc.argv || [];
  return proc.defaultApp && argv.length >= 2 ? [proc.execPath, [path.win32.resolve(typeof proc.cwd === 'function' ? proc.cwd() : '', argv[1])]] : [];
};
const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

// handler: the program Windows opens a magnet link with now, by the name Windows shows ('' for none).
// ours: that program is this one. Windows names a program by its file's description: "Spritz" as installed,
// "Electron" from a checkout, where the command under the magnet key is looked at as well.
// known: false when Windows could not be asked.
function magnetStatus(app, proc = process) {
  if (proc.platform !== 'win32') return { windows: false, handler: '', ours: false, known: false };
  try {
    const handler = String(app.getApplicationNameForProtocol('magnet://') || '');
    const ours = !!handler && (sameName(handler, app.getName()) || (!!proc.defaultApp && app.isDefaultProtocolClient('magnet', ...checkoutOf(proc))));
    return { windows: true, handler, ours, known: true };
  } catch (e) { return { windows: true, handler: '', ours: false, known: false }; }
}

// The Settings page where the person chooses. Windows 11 (build 22000 on) has a page for one program; Windows 10
// has the list of all of them.
function defaultAppsPage(release) {
  const build = +(String(release || '').split('.')[2] || 0);
  return build >= 22000 ? 'ms-settings:defaultapps?registeredAppUser=Spritz' : 'ms-settings:defaultapps';
}

// The person asked for magnet links (the button in Settings). Unlike a start, this writes the magnet key over
// another program's: where nobody has made a choice in Windows' own Settings, that is enough. Where somebody has,
// Windows keeps to the choice and only the person can change it: its Settings are opened for them.
// Resolves to the status afterwards, with settings: true when Windows' Settings were opened.
async function claimMagnet(app, { proc = process, shell, release = require('os').release() } = {}) {
  if (proc.platform !== 'win32') return { windows: false, handler: '', ours: false, known: false, settings: false };
  try { app.setAsDefaultProtocolClient('magnet', ...checkoutOf(proc)); } catch (e) { /* the status below says how it stands */ }
  const now = magnetStatus(app, proc);
  if (now.ours) return { ...now, settings: false };
  let settings = false;
  try { await shell.openExternal(defaultAppsPage(release)); settings = true; } catch (e) { /* said in the window instead */ }
  return { ...now, settings };
}

module.exports = { registerSchemes, magnetStatus, claimMagnet, defaultAppsPage };
