'use strict';
/* AirPlay picker after a Dock reopen (native/airplay/airplay_addon.mm).
 * On macOS closing the window leaves the app running; the Dock re-creates the window and
 * createMainWindow -> attachPlayer calls attachPicker(newHandle) again. AttachPicker only added the
 * picker to a content view when it first created it; on every later call it just set the frame. The
 * picker stayed in the closed window (window == nil), so OpenPicker returned false and every AirPlay
 * press showed "AirPlay picker unavailable" for the rest of the process's life.
 * The existing-picker path must move the picker into the content view it was handed. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const mm = fs.readFileSync(path.join(__dirname, '../native/airplay/airplay_addon.mm'), 'utf8');

// Body of AttachPicker with the `if (!gPicker) { ... }` creation block cut out: what runs when the
// picker already exists, i.e. on the reopened window.
function existingPickerPath() {
  const start = mm.indexOf('Napi::Value AttachPicker(');
  assert.ok(start > 0, 'AttachPicker missing');
  const body = mm.slice(start, mm.indexOf('\nNapi::Value ', start + 1));
  const at = body.indexOf('if (!gPicker) {');
  assert.ok(at > 0, 'picker creation block missing');
  let depth = 0, i = body.indexOf('{', at);
  for (; i < body.length; i++) { if (body[i] === '{') depth++; else if (body[i] === '}' && --depth === 0) break; }
  return body.slice(0, at) + body.slice(i + 1);
}

test('attachPicker on a new window moves the existing picker into that window', () => {
  const rest = existingPickerPath();
  assert.match(rest, /parentPicker\(gPicker, content,/, 'an existing picker must be re-parented into the new content view, not only re-framed');
});

const clang = (() => { try { return execFileSync('xcrun', ['--find', 'clang'], { encoding: 'utf8' }).trim(); } catch (e) { return null; } })();
test('parentPicker against real NSViews', { skip: process.platform !== 'darwin' || !clang ? 'needs macOS clang' : false }, () => {
  const begin = mm.indexOf('// PICKER-PARENT-BEGIN'), end = mm.indexOf('// PICKER-PARENT-END');
  assert.ok(begin > 0 && end > begin, 'PICKER-PARENT block missing');
  const harness = `#import <AppKit/AppKit.h>
${mm.slice(begin, end)}
int main(void) { @autoreleasepool {
  NSView* first = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 800, 600)];
  NSView* second = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 800, 600)];
  NSView* picker = [[NSView alloc] initWithFrame:NSZeroRect];
  parentPicker(picker, first, NSMakeRect(0, 599, 1, 1));
  BOOL firstOk = picker.superview == first;
  NSView* other = [[NSView alloc] initWithFrame:NSZeroRect]; [first addSubview:other];
  parentPicker(picker, first, NSMakeRect(5, 5, 30, 30));            // same window again: stays, re-framed, kept on top
  BOOL sameOk = picker.superview == first && first.subviews.count == 2 && NSEqualRects(picker.frame, NSMakeRect(5, 5, 30, 30));
  parentPicker(picker, second, NSMakeRect(10, 20, 30, 30));          // reopened window
  BOOL movedOk = picker.superview == second && first.subviews.count == 1 && NSEqualRects(picker.frame, NSMakeRect(10, 20, 30, 30));
  printf("%d %d %d\\n", firstOk, sameOk, movedOk);
} return 0; }
`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-reparent-'));
  try {
    const src = path.join(dir, 't.m'), bin = path.join(dir, 't');
    fs.writeFileSync(src, harness);
    execFileSync('xcrun', ['clang', '-fobjc-arc', '-framework', 'AppKit', src, '-o', bin], { stdio: 'pipe' });
    assert.equal(execFileSync(bin, { encoding: 'utf8' }).trim(), '1 1 1');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
