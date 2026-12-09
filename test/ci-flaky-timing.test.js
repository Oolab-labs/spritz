'use strict';
// Two tests failed once each on GitHub's macOS runners and passed on rerun:
//   - cast-dlna 'a Play that times out but IS playing counts as success' failed with
//     "TV could not start playback (timeout)": the GetTransportInfo poll that should have found the
//     fake renderer PLAYING has a 50 ms budget at SPRITZ_SOAP_TIMEOUT_SCALE=0.02, and a loaded runner
//     took longer than that to answer it.
//   - proxy-lifecycle hit the 60 s file timeout right after its six 2 s-deadline cases, i.e. in
//     'header deadline retires the upstream and answers 504', whose 100 ms deadline can fire before
//     the upstream has even received the request — the proxy then destroys it, `arrival` never
//     resolves and the test awaits it forever.
// Both depend on how fast the machine is. This runs both files with every HTTP server taking up its
// connections 300 ms late (test/stall-connections.js), which turns "sometimes on CI" into "every
// time" (cast-dlna fails with exactly the CI error; proxy-lifecycle's 100 ms cases lose their race),
// and requires them to pass anyway.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('child_process');
const path = require('path');

const root = path.join(__dirname, '..');
for (const file of ['test/cast-dlna.test.js', 'test/proxy-lifecycle.test.js']) {
  test(`${file} passes on a stalled machine`, () => {
    const env = Object.assign({}, process.env, { SPRITZ_SOAP_TIMEOUT_SCALE: '0.02' });
    delete env.NODE_TEST_CONTEXT; // run the child as its own test runner, not as our subtest
    const r = spawnSync(process.execPath,
      ['--require', path.join(__dirname, 'stall-connections.js'), '--test', '--test-reporter=tap', '--test-timeout=15000', file],
      { cwd: root, env, encoding: 'utf8', timeout: 45000 });
    const out = (r.stdout || '') + (r.stderr || '');
    assert.equal(r.status, 0, `${file} failed under a 300 ms connection stall:\n` + out.split('\n').filter((l) => /not ok|error:|failureType/.test(l)).join('\n'));
  });
}
