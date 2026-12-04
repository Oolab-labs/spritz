'use strict';

// Clipboard text for the URL box's magnet/link auto-paste. Electron 44 made the main-process
// clipboard.readText() return a Promise (it was a plain string through 43); awaiting handles both.
// Text only, capped, and every failure is "nothing on the clipboard".

const MAX = 8192;

async function readClipboardText(clipboard) {
  try {
    const t = await clipboard.readText();
    return typeof t === 'string' ? t.slice(0, MAX) : '';
  } catch (e) {
    return '';
  }
}

module.exports = { readClipboardText, MAX };
