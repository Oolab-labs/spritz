'use strict';
// UI polish 2026-12-08, P-9 and P-8. The countdown bar started empty while the label already said 8, and its last
// step was 87.5%: the next episode began with the bar never full. Long episode names were cut to one line, which
// usually loses the part that matters ("…S01E0"), with no way to read the rest.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '../src/renderer/player.css'), 'utf8');

function body(name) {
  const start = src.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name + ' exists');
  let depth = 0, i = src.indexOf('{', start);
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) break; }
  return src.slice(start, i + 1);
}

test('the bar moves in step with the label and is full on the last second', () => {
  const fill = { style: {} }, label = {};
  const ctx = { UPNEXT_SECONDS: 8, upNextFill: fill, upNextGoLabel: label, sourceIntent: 1, acceptUpNext() { ctx.accepted = true; },
    closeUpNext() {}, sendTvUpNext() {}, releaseTvUpNext() {}, upNext: { left: 8, intent: 1 } };
  vm.createContext(ctx);
  vm.runInContext(body('countdownWidth') + '\n' + body('tickUpNext'), ctx);
  assert.equal(ctx.countdownWidth(8), '12.5%', 'one step showing when the label says 8');
  const seen = [];
  for (let i = 0; i < 7; i++) { ctx.tickUpNext(); seen.push(fill.style.width + ' @' + label.textContent.slice(-1)); }
  assert.deepEqual(seen, ['25% @7', '37.5% @6', '50% @5', '62.5% @4', '75% @3', '87.5% @2', '100% @1']);
  assert.match(body('offerUpNext'), /upNextFill\.style\.width = [^;]*countdownWidth\(UPNEXT_SECONDS\)/);
});

test('a long name wraps to two lines and the whole name is in a tooltip', () => {
  const at = css.indexOf('\n.upnext-n {');
  const rule = css.slice(at, css.indexOf('}', at));
  assert.doesNotMatch(rule, /white-space:\s*nowrap/);
  assert.match(rule, /-webkit-line-clamp:\s*2/);
  assert.match(body('offerUpNext'), /upNextName\.title = /);
  assert.match(src, /name\.className = 'pl-name';[^\n]*name\.title = /, 'playlist rows too');
});
