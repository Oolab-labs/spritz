'use strict';

// Which filter mpv enlarges a film's COLOUR with, on Windows.
//
// A film stores its colour at half its size. The player's high-quality profile enlarges it to the film's full size
// with mpv's most expensive filter, and only then shrinks the picture to the screen. On a laptop with Intel graphics
// (UHD 620, 1366x768 screen) that one step dropped 60% of the frames of a 4K film; with the plain filter it dropped
// none, and every other setting stayed as it was (measured 2026-12-30). Where the picture is then shrunk by this much,
// the detail the expensive filter would have added is thrown away again.
//
// So: the plain one where the film is shrunk to three quarters or less, and otherwise '', mpv's word for "the same
// filter as the rest of the picture", which is what the profile has. The size of the screen decides, not that of the
// window: then it does not change while a window is dragged larger.
const SHRUNK_TO = 0.75;

function chromaScaler({ width, height, screenWidth, screenHeight }) {
  if (![width, height, screenWidth, screenHeight].every((n) => Number.isFinite(n) && n > 0)) return '';
  return Math.min(screenWidth / width, screenHeight / height) <= SHRUNK_TO ? 'bilinear' : '';
}

module.exports = { chromaScaler };
