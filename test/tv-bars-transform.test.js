'use strict';
// Countdown bars animate with transform, not width (UI review 2026-12-17, scope item E). A width transition lays the
// page out again every frame, at 3840x2160 on the LG (dpr 2); scaleX is applied by the compositor.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const rule = (sel) => { const i = html.indexOf(sel + ' {'); assert.ok(i >= 0, sel); return html.slice(i, html.indexOf('}', i)); };

for (const [sel, fill] of [['#codebar i', 'barfill'], ['#upnext-bar i', 'upnext-fill']]) {
  test(sel + ' fills with scaleX from the left; nothing transitions width', () => {
    const r = rule('.bar i') + rule(sel); // what every bar is, and what a moving one adds
    assert.doesNotMatch(r, /transition:[^;]*width/);
    assert.match(r, /transition: transform [\d.]+s linear/);
    assert.match(r, /transform-origin: 0 50%/);
    assert.match(r, /width: 100%/);
    assert.doesNotMatch(html, new RegExp("(getElementById\\('" + fill + "'\\)|el\\('" + fill + "'\\)|\\bf)\\.style\\.width"), 'the fill is never sized by width');
  });
}
test('the scripts set scaleX between 0 and 1', () => {
  assert.match(html, /f\.style\.transform = 'scaleX\(' \+ Math\.max\(0, Math\.min\(1, \(pairExpiresAt - now\) \/ total\)\) \+ '\)';/);
  assert.match(html, /el\('upnext-fill'\)\.style\.transform = 'scaleX\(' \+ Math\.max\(0, Math\.min\(1, parseFloat\(v\.fill\) \/ 100\)\) \+ '\)';/);
});
