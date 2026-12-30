'use strict';
// A 4K film dropped 60% of its frames on a Windows laptop with Intel graphics and a 1366x768 screen, all of them for
// one filter whose work the small screen then threw away: see src/main/chroma-scaler.js. The whole app runs here.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macApp } = require('./helpers/mac-app');

async function shown(size, screen, platform = 'win32') {
  const m = await macApp({ platform, screen, file: platform === 'win32' ? 'C:\\Film.mkv' : '/Film.mkv' }); await m.open(5);
  m.filmSize(...size); await m.settle();
  const got = m.mpvSet.cscale; m.end(); return got;
}

test('a 4K film on a small screen gets the plain colour filter', async () => {
  assert.equal(await shown([3840, 2160], { width: 1366, height: 768 }), 'bilinear');
  assert.equal(await shown([3840, 1600], { width: 1920, height: 1080 }), 'bilinear', 'a wide film');
});

test('where the film is not shrunk much it keeps the better one', async () => {
  assert.equal(await shown([3840, 2160], { width: 3840, height: 2160 }), '');
  assert.equal(await shown([1920, 1080], { width: 1920, height: 1080 }), '');
  assert.equal(await shown([1280, 720], { width: 1366, height: 768 }), '');
});

test('a 4K screen that Windows enlarges by half is still a 4K screen', async () => {
  assert.equal(await shown([3840, 2160], { width: 2560, height: 1440, scale: 1.5 }), '');
});

test('the next film is judged by its own size, and so is a window taken to another screen', async () => {
  const screen = { width: 1366, height: 768 }, m = await macApp({ platform: 'win32', screen, file: 'C:\\Film.mkv' }); await m.open(5);
  m.filmSize(3840, 2160); await m.settle(); assert.equal(m.mpvSet.cscale, 'bilinear');
  m.filmSize(1280, 720); await m.settle(); assert.equal(m.mpvSet.cscale, '');
  m.filmSize(3840, 2160); Object.assign(screen, { width: 3840, height: 2160 });
  m.main('mainWindow').emit('moved'); await m.settle(); assert.equal(m.mpvSet.cscale, '');
  m.end();
});

test('the Mac is left as it was', async () => {
  assert.equal(await shown([3840, 2160], { width: 1366, height: 768 }, 'darwin'), undefined);
});
