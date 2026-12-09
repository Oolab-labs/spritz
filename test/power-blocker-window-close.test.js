'use strict';
// Playing anything makes the renderer call soda.power.block(), which starts a 'prevent-display-sleep'
// assertion in main (psbId). The only release was the renderer's stop(). Closing the window with Cmd+W
// or the red button mid-film never reaches stop(), and on macOS the app stays alive windowless, so the
// assertion was held until quit: the Mac's display never slept, with nothing on screen to say why.
// Here the real 'closed' handler from main.js runs against a stub powerSaveBlocker.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const mainSource = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');

function closedHandlerSource() {
  const head = "mainWindow.on('closed', () => {";
  const start = mainSource.indexOf(head);
  assert.ok(start >= 0, 'main.js window closed handler not found');
  let depth = 0;
  for (let i = start + head.length - 1; i < mainSource.length; i++) {
    if (mainSource[i] === '{') depth++;
    else if (mainSource[i] === '}' && --depth === 0) return mainSource.slice(start, i + 1) + ');';
  }
  throw new Error('unbalanced closed handler');
}

function closeWindow(psbId) {
  const handlers = {}, stopped = [];
  const noop = { teardown() {}, stop() {}, cancel() {} };
  const sandbox = { torrent: noop, mpvAddon: null, receivers: null, lan: noop, cast: noop, dlna: noop,
    mini: false, prevBounds: null, rendererReady: true, psbId,
    powerSaveBlocker: { stop: (id) => stopped.push(id) },
    mainWindow: { on: (ev, fn) => { handlers[ev] = fn; } } };
  vm.runInNewContext(closedHandlerSource(), sandbox);
  handlers.closed();
  return { sandbox, stopped };
}

test('closing the window mid-film releases the display-sleep blocker', () => {
  const { sandbox, stopped } = closeWindow(7);
  assert.deepEqual(stopped, [7], 'prevent-display-sleep assertion outlived its window');
  assert.equal(sandbox.psbId, -1, 'a later power:block in the reopened window must be able to start a new one');
});

test('closing the window with nothing blocked stops nothing', () => {
  const { sandbox, stopped } = closeWindow(-1);
  assert.deepEqual(stopped, []);
  assert.equal(sandbox.psbId, -1);
});
