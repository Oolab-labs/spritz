'use strict';
// "Still watching?" (#60) asks after 3 automatic episodes with no key pressed for 90 minutes. It only ever counted
// keys pressed on the Mac, so someone watching on the Spritz TV app and using its remote was still asked, as if
// nobody were there. The TV now reports remote use (at most every 30 s), and the Mac counts it as input.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const proto = require('../src/main/receiver-protocol');

test('the TV can report remote use, and it parses', () => {
  const m = proto.activity('sid');
  assert.equal(m.type, 'activity');
  assert.ok(proto.parse(JSON.stringify(m)).ok);
});

test('the TV reports remote use at most once every 30 s', () => {
  const A = require('../webos-receiver/remote-activity');
  const sent = [];
  const a = A.create(() => { sent.push(1); return true; });
  a.note(1000); a.note(2000); a.note(30999);
  assert.equal(sent.length, 1, 'presses inside 30 s are one report');
  a.note(31000);
  assert.equal(sent.length, 2);
});

test('a report that could not be sent is tried again on the next press', () => {
  const A = require('../webos-receiver/remote-activity');
  let up = false; const sent = [];
  const a = A.create(() => { if (!up) return false; sent.push(1); return true; });
  a.note(1000); up = true; a.note(2000);
  assert.equal(sent.length, 1);
});

test('the TV app loads the helper and reports keys and pointer moves', () => {
  const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
  assert.match(html, /<script src="remote-activity\.js"><\/script>/);
  const keydown = html.slice(html.indexOf("document.addEventListener('keydown'"));
  assert.match(keydown.slice(0, 200), /noteRemoteActivity\(\)/, 'counted before any screen takes the key');
  const move = html.slice(html.indexOf("document.addEventListener('mousemove'"));
  assert.match(move.slice(0, 200), /noteRemoteActivity\(\)/);
});

const renderer = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
function body(src, name) {
  const start = src.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name + ' exists');
  let depth = 0, i = src.indexOf('{', start);
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) break; }
  return src.slice(start, i + 1);
}

test('remote use on the TV playing for this Mac counts as input; another TV does not', () => {
  const ctx = { activeReceiver: { id: 'lg-1' }, tvUpNext: null, inputs: 0 };
  ctx.noteInput = () => { ctx.inputs++; };
  vm.createContext(ctx);
  vm.runInContext(body(renderer, 'tvRemoteActivity') + '\nthis.f = tvRemoteActivity;', ctx);
  ctx.f({ type: 'activity', receiverId: 'lg-1' });
  assert.equal(ctx.inputs, 1);
  ctx.f({ type: 'activity', receiverId: 'other' });
  assert.equal(ctx.inputs, 1, 'a TV not playing for us says nothing about who is watching');
  ctx.activeReceiver = null; ctx.tvUpNext = 'lg-1';
  ctx.f({ type: 'activity', receiverId: 'lg-1' });
  assert.equal(ctx.inputs, 2, 'the TV holding the Up Next card counts too');
});

test('the renderer routes activity events, and main forwards them', () => {
  assert.match(renderer, /ev\.type === 'activity'\) tvRemoteActivity\(ev\)/);
  const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  assert.match(main, /receivers\.on\('activity'/);
});
