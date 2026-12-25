'use strict';

// The Help menu: where the logs and crash reports are, how to report a problem, and which build this is.
// Pure (everything it touches is passed in) so it is unit-tested. Nothing here sends data anywhere: the
// "Report an Issue" item opens a fixed GitHub URL with no query string, and the person writes the report.
const path = require('path');

const REPO = 'https://github.com/Oolab-labs/spritz';

// `platform`: Windows calls its file manager File Explorer. `logsDir`: where the system keeps crash reports
// (macOS writes one for every app that crashes). Windows keeps no such folder for an app that does not
// collect its own dumps, so main passes none there, and an item with nothing to open is left out.
function helpMenu({ shell, userDataDir, logsDir, exists, installer, version, checkForUpdates, licensesDir, platform = process.platform }) {
  const win = platform === 'win32';
  const inFileManager = win ? ' in File Explorer' : ' in Finder';
  return {
    role: 'help',
    submenu: [
      { label: 'Spritz Help', click: () => shell.openExternal(REPO + '#readme') },
      { label: 'Report an Issue…', click: () => shell.openExternal(REPO + '/issues/new') },
      { label: 'Check for Updates…', click: () => checkForUpdates() },
      { type: 'separator' },
      { label: 'Show Logs' + inFileManager, click: () => {
        const log = (win ? path.win32 : path.posix).join(userDataDir, 'mpv.log');
        if (exists(log)) shell.showItemInFolder(log); else shell.openPath(userDataDir);
      } },
      ...(logsDir ? [{ label: 'Show Crash Reports' + inFileManager, click: () => shell.openPath(logsDir) }] : []),
      { label: 'Show Receiver Installer' + inFileManager, enabled: !!installer, click: () => { if (installer) shell.showItemInFolder(installer); } },
      { label: 'Show Licenses' + inFileManager, enabled: !!(licensesDir && exists(licensesDir)), click: () => shell.openPath(licensesDir) },
      { type: 'separator' },
      { label: 'Spritz ' + version, enabled: false }
    ]
  };
}

module.exports = { helpMenu };
