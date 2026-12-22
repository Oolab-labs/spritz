'use strict';
// For check-layout.js only: the window's own scripts run, over a main process that answers nothing.
// `emit(name, event)` is the main process speaking, by the name the window listens to it with ('torrent.onMetadata').
const heard = {};
const at = (name) => new Proxy(function () {}, {
  get: (_, k) => typeof k === 'symbol' || k === 'then' ? undefined : at(name ? name + '.' + k : k),
  apply: (_, self, args) => { if (/(^|\.)on[A-Z]/.test(name)) { heard[name] = args[0]; return () => {}; } return Promise.resolve(); }
});
globalThis.soda = at('');
globalThis.emit = (name, event) => heard[name](event);
