'use strict';
// For windows-layout.js only: the window's own scripts run, over a main process that answers nothing, and are told
// where they run as the real preload tells them (soda.platform): --spritz-platform=win32, or nothing for the Mac.
// `emit(name, event)` is the main process speaking, by the name the window listens to it with ('torrent.onMetadata').
const heard = {};
const platform = (process.argv.find((a) => a.startsWith('--spritz-platform=')) || '').slice('--spritz-platform='.length);
const at = (name) => new Proxy(function () {}, {
  get: (_, k) => typeof k === 'symbol' || k === 'then' ? undefined : !name && k === 'platform' && platform ? platform : at(name ? name + '.' + k : k),
  apply: (_, self, args) => { if (/(^|\.)on[A-Z]/.test(name)) { heard[name] = args[0]; return () => {}; } return Promise.resolve(); }
});
globalThis.soda = at('');
globalThis.emit = (name, event) => heard[name](event);
