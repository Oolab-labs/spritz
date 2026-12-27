'use strict';
// The TV shows the film's name in its control bar and, after Up Next's Play now, top-left as the new film
// starts. main sent the raw file name, so the TV read "Show.S01E02.mp4" where the Mac reads "Show.S01E02".
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

test('the receiver title drops the file extension, as the Mac title does', () => {
  const { receiverTitle } = require('../src/main/receiver-title');
  assert.equal(receiverTitle('file:///Users/x/Show.S01.Test/Show.S01E02.mp4'), 'Show.S01E02');
  assert.equal(receiverTitle('file:///Volumes/Films/My%20Film%20(2020).mkv'), 'My Film (2020)');
  assert.equal(receiverTitle('/Volumes/Films/100% Wolf #1.mkv'), '100% Wolf #1', 'a plain path is not percent-encoded');
  assert.equal(receiverTitle('http://127.0.0.1:5123/stream/3/Pack.S02E05.1080p.m4v'), 'Pack.S02E05.1080p');
});

test('a name without an extension keeps every part of it', () => {
  const { receiverTitle } = require('../src/main/receiver-title');
  assert.equal(receiverTitle('/x/Show.S01E02'), 'Show.S01E02');
  assert.equal(receiverTitle(''), null);
});

test('main sends the receiver that title', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  assert.match(src, /const title = receiverTitle\(src\);/);
});
