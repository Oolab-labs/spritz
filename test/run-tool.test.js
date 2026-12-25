'use strict';
// build/collect-licenses.js and build/audit-gate.js start `npm`, and build/package-receiver.js starts
// `ares-package`. On Windows those are .cmd files: Node does not start one directly (ENOENT for the bare
// name, EINVAL for the full one), so the three scripts stopped there with "npm ls produced no output" and
// "ares-package not found" although both were installed. build/run-tool.js sends them through the command
// interpreter on Windows, as one line that it writes itself.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { toolInvocation, cmdQuote, runTool } = require('../build/run-tool');

test('on macOS and Linux the tool is started directly, with its arguments as they were given', () => {
  for (const platform of ['darwin', 'linux']) {
    assert.deepStrictEqual(toolInvocation('npm', ['ls', '--omit=dev', '--all', '--json'], platform),
      { file: 'npm', args: ['ls', '--omit=dev', '--all', '--json'], options: {} });
    // A path with a space is one argument and stays one: no shell reads it.
    assert.deepStrictEqual(toolInvocation('ares-package', ['/tmp/a b/webos-receiver', '-o', '/Users/x/spritz/dist-receiver'], platform).args,
      ['/tmp/a b/webos-receiver', '-o', '/Users/x/spritz/dist-receiver']);
  }
});

test('on Windows it is one line for the command interpreter, and no argument list', () => {
  const inv = toolInvocation('npm', ['audit', '--omit=dev', '--json'], 'win32');
  assert.strictEqual(inv.file, 'npm audit "--omit=dev" --json');
  assert.deepStrictEqual(inv.args, [], 'Node joins a list with spaces and quotes nothing, so none is passed');
  assert.deepStrictEqual(inv.options, { shell: true });
});

test('Windows: a path with a space, or with a character cmd.exe acts on, is quoted', () => {
  const stage = 'C:\\Users\\John Smith\\AppData\\Local\\Temp\\spritz-receiver-a1B2c3\\webos-receiver';
  const out = 'D:\\a\\spritz\\spritz\\dist-receiver';
  assert.strictEqual(toolInvocation('ares-package', [stage, '-o', out], 'win32').file,
    'ares-package "C:\\Users\\John Smith\\AppData\\Local\\Temp\\spritz-receiver-a1B2c3\\webos-receiver" -o D:\\a\\spritz\\spritz\\dist-receiver');
  assert.strictEqual(cmdQuote('C:\\Tom & Jerry\\out'), '"C:\\Tom & Jerry\\out"');
  assert.strictEqual(cmdQuote('C:\\work(1)\\out'), '"C:\\work(1)\\out"');
  assert.strictEqual(cmdQuote('C:\\a^b'), '"C:\\a^b"');
  assert.strictEqual(cmdQuote('\\\\nas\\share\\Films and Shows'), '"\\\\nas\\share\\Films and Shows"', 'a network path');
  assert.strictEqual(cmdQuote('\\\\nas\\share\\out'), '\\\\nas\\share\\out');
  assert.strictEqual(cmdQuote(''), '""');
});

// "C:\My Folder\" in quotes ends in \" , which the program reads as a quote that belongs to the argument.
test('Windows: a backslash at the end of a quoted argument is doubled', () => {
  assert.strictEqual(cmdQuote('C:\\My Folder\\'), '"C:\\My Folder\\\\"');
  assert.strictEqual(cmdQuote('C:\\plain\\'), 'C:\\plain\\', 'not quoted, so nothing to double');
});

// Quoting cannot make these safe: a quote ends the quoting, cmd.exe replaces %NAME% inside quotes too, and a
// line break ends the command. Such an argument is refused before anything is started.
test('Windows: an argument that cannot be written safely is refused', () => {
  for (const bad of ['C:\\a"b', 'C:\\100%\\out', '%TEMP%\\x', 'one\ntwo', 'one\r\ntwo']) {
    assert.throws(() => cmdQuote(bad), /cannot pass/, JSON.stringify(bad));
    assert.throws(() => toolInvocation('ares-package', ['--check', bad], 'win32'), /cannot pass/);
  }
  // The same text is no trouble where no shell reads it.
  assert.deepStrictEqual(toolInvocation('ares-package', ['--check', 'a"b %x%'], 'darwin').args, ['--check', 'a"b %x%']);
});

// The real thing, on whatever machine runs the suite: through cmd.exe on Windows, directly elsewhere. The
// program started is node itself, found by name like npm is, and it reports the arguments it received.
test('a tool started this way receives each argument exactly as it was given', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritz tool & test '));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const script = path.join(dir, 'echo args.js');
  fs.writeFileSync(script, 'process.stdout.write(JSON.stringify(process.argv.slice(2)));');
  const args = ['--omit=dev', path.join(dir, 'webos-receiver'), '-o', 'plain', 'a;b,c', '(x)', 'it\'s'];
  // One PATH, with this node's folder first. Windows spells the variable "Path"; two spellings in one
  // environment would leave it to chance which one the child sees.
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (k.toUpperCase() !== 'PATH') env[k] = v;
  env.PATH = path.dirname(process.execPath) + path.delimiter + (process.env.PATH || '');
  const out = runTool('node', [script, ...args], { encoding: 'utf8', env });
  assert.deepStrictEqual(JSON.parse(out), args);
});

test('a tool that is not installed still throws, so the scripts can say so', () => {
  assert.throws(() => runTool('spritz-no-such-tool-' + process.pid, ['--version'], { stdio: 'ignore' }));
});

test('the three build scripts start their tools through it', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'build', f), 'utf8');
  assert.match(read('collect-licenses.js'), /runTool\('npm', \['ls', '--omit=dev', '--all', '--json'\]/);
  assert.match(read('audit-gate.js'), /runTool\('npm', \['audit', '--omit=dev', '--json'\]/);
  const receiver = read('package-receiver.js');
  assert.strictEqual((receiver.match(/runTool\('ares-package'/g) || []).length, 3);
  for (const f of ['collect-licenses.js', 'audit-gate.js', 'package-receiver.js']) {
    assert.doesNotMatch(read(f), /execFileSync\('(npm|ares-package)'/, f + ' no longer starts a .cmd tool directly');
  }
});
