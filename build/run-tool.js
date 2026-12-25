'use strict';

// How the build scripts start a command-line tool that npm installed: `npm` itself, `ares-package`.
//
// On macOS and Linux such a tool is a file that can be executed, and it is started directly, with its
// arguments as a list. On Windows it is a .cmd file. Node will not start one of those directly: a bare name
// is not found at all (ENOENT), and the full name is refused (EINVAL) since Node closed a hole in how
// arguments reach batch files. It has to go through the command interpreter, which takes ONE line of text
// and reads it again: quotes, %NAME% and & mean something to it. So on Windows the line is put together
// here, by rules that are written down and tested, rather than left to whoever calls.
//
// Every argument the build scripts pass is either a fixed word ('ls', '--omit=dev', '--json', '-o') or a
// path that this build made itself (a folder under the system's temporary folder, a folder of the
// checkout). Nothing comes from a file's contents, the network or a person at a prompt. Even so, an
// argument that cannot be written safely for cmd.exe is refused, not passed along in the hope that it
// is harmless.

const { execFileSync } = require('child_process');

// One argument, as text that cmd.exe and then the program's own argument reader both take back as that
// argument. Inside double quotes cmd.exe leaves spaces and & | < > ( ) ^ alone.
function cmdQuote(arg) {
  const a = String(arg);
  // A double quote ends the quoting, % starts a variable even inside quotes, and a line break ends the
  // command. No Windows path contains the first or the last; a folder may be named with a %.
  if (/["%\r\n]/.test(a)) throw new Error('cannot pass ' + JSON.stringify(a) + ' to a Windows command safely: it contains a quote, a % or a line break');
  if (a !== '' && !/[\s&|<>()^,;=!]/.test(a)) return a;
  // A backslash just before the closing quote would make the program read \" as a quote that is part of
  // the argument; doubled, it is a backslash again.
  return '"' + a.replace(/\\+$/, (m) => m + m) + '"';
}

// What to hand to execFileSync: { file, args, options }. `platform` is a parameter so that the Windows
// rule can be tested on any machine.
function toolInvocation(name, args = [], platform = process.platform) {
  if (platform !== 'win32') return { file: name, args: [...args], options: {} };
  // One string and no argument list: Node would join a list with spaces and quote nothing.
  return { file: [name, ...args.map(cmdQuote)].join(' '), args: [], options: { shell: true } };
}

// execFileSync for such a tool. Same return value, same exceptions: a tool that is not installed still
// throws (ENOENT here, a non-zero exit from the command interpreter on Windows).
function runTool(name, args, options = {}) {
  const inv = toolInvocation(name, args);
  return execFileSync(inv.file, inv.args, { ...options, ...inv.options });
}

module.exports = { runTool, toolInvocation, cmdQuote };
