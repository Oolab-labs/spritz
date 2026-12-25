'use strict';
// The Playback and View menus, as a pure template so the macOS conventions they follow are testable:
// - Space is the play/pause key. It is shown but not registered (registerAccelerator: false): the page
//   handles Space, which keeps it working in text fields. Command-P is Print on the Mac.
// - Full screen reads "Enter Full Screen" / "Exit Full Screen" with the standard Control-Command-F.
// - A bare letter is never registered with the menu: it would swallow that letter while typing a URL.
//   The page handles those keys only when nothing is being typed.
// - Developer Tools only in debug builds.
function playbackAndViewMenus({ isMac, act, fullScreen, showDevTools }) {
  const shown = (accelerator) => ({ accelerator, registerAccelerator: false });
  return [
    {
      label: 'Playback',
      submenu: [
        { label: 'Play/Pause', ...shown('Space'), click: act('playpause') },
        { label: 'Stop', accelerator: 'CmdOrCtrl+.', click: act('stop') }
      ]
    },
    {
      label: 'View',
      submenu: [
        { label: fullScreen ? 'Exit Full Screen' : 'Enter Full Screen', accelerator: isMac ? 'Ctrl+Cmd+F' : 'F11', click: act('fullscreen') },
        { label: 'Show/Hide Stats', ...shown('I'), click: act('stats') },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: act('settings') },
        { type: 'separator' },
        { label: 'Float on Top', accelerator: 'CmdOrCtrl+Shift+T', click: act('float') },
        { label: 'Mini Player', accelerator: 'CmdOrCtrl+Shift+M', click: act('mini') },
        { type: 'separator' },
        {
          label: 'Anime4K Upscale',
          submenu: [
            { label: 'Off', accelerator: 'Ctrl+0', click: act('shader-off') },
            { label: 'Mode A (1080p source)', accelerator: 'Ctrl+1', click: act('shader-A') },
            { label: 'Mode B (720p source)', accelerator: 'Ctrl+2', click: act('shader-B') },
            { label: 'Mode C (480p source)', accelerator: 'Ctrl+3', click: act('shader-C') }
          ]
        },
        ...(showDevTools ? [{ type: 'separator' }, { role: 'toggleDevTools' }] : [])
      ]
    }
  ];
}

// The Window menu. The Mac's is the system's own (Minimize, Zoom, Bring All to Front). That role gives Windows
// "Zoom" too, a word Windows does not use: there a window is maximized and restored, by the same toggle as the
// page's own maximize button, and not while it is in full screen (the app ignores it then).
function windowMenu({ platform, maximized, fullScreen, toggleMaximize }) {
  if (platform !== 'win32') return { role: 'windowMenu' };
  return {
    label: 'Window',
    submenu: [
      { role: 'minimize' },
      { label: maximized ? 'Restore' : 'Maximize', enabled: !fullScreen, click: () => toggleMaximize() },
      { role: 'close' }
    ]
  };
}
module.exports = { playbackAndViewMenus, windowMenu };
