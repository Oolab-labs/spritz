'use strict';
// A valid lang-prefs.json written by normal use must reload without being judged
// invalid. Adding a second kind of preference to a show used to append the new key
// after `ts`, the load-time canonical comparison then disagreed on key order, and
// every such session left another lang-prefs.json.invalid-<hex> copy in userData.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../src/main/history.js'), 'utf8');
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz-langprefs-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  function load() {
    const ctx = { module: { exports: {} }, console: { warn() {} },
      require: (n) => n === 'electron' ? { app: { getPath: () => dir } } : require(n),
      setTimeout: () => 0, clearTimeout: () => {} };
    vm.runInNewContext(source, ctx);
    return ctx.module.exports();
  }
  return { dir, load };
}
const backups = (dir) => fs.readdirSync(dir).filter((n) => n.includes('.invalid-'));
test('adding a new kind of preference to a show does not make the next launch back up lang-prefs.json', (t) => {
  const { dir, load } = setup(t);
  const h = load();
  h.setPref('show', { audioLang: 'eng' });
  h.setPref('show', { subLang: 'fra' });
  h.setPref('show', { subDelay: 0.5 });
  assert.equal(h.flush(), true);
  const before = fs.readFileSync(path.join(dir, 'lang-prefs.json'), 'utf8');
  const reopened = load();
  assert.deepEqual(backups(dir), []);
  assert.equal(reopened.getPref('show').audioLang, 'eng');
  assert.equal(reopened.getPref('show').subLang, 'fra');
  assert.equal(reopened.getPref('show').subDelay, 0.5);
  // No needless rewrite either: the store was not marked dirty on load.
  assert.equal(reopened.flush(), true);
  assert.equal(fs.readFileSync(path.join(dir, 'lang-prefs.json'), 'utf8'), before);
  load(); assert.deepEqual(backups(dir), []);
});
