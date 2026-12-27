'use strict';

// No console windows on Windows.
//
// The packaged app is a window program with no console of its own. Windows then gives every console
// program it starts (ffmpeg.exe, ffprobe.exe, yt-dlp.exe) a new, visible console window: one flashes up
// for each probe and each scrubber thumbnail, and one stays on screen for as long as a cast is being
// converted. Node only asks Windows not to when the caller passes `windowsHide: true`, and none of the
// places that start a program does.
//
// Rather than change every one of them (and the tests that stand in for child_process by name), the four
// functions that start a program are replaced, once, at startup, by versions that add the option when the
// caller has not said either way. A caller that wants a window says `windowsHide: false` and gets one.
// Everything else about a call (its arguments, its result, its errors) is left as Node has it.
//
// install() must run before any module that takes its own reference (`const { spawn } = require(...)`) is
// loaded. It is called only on Windows; elsewhere Node ignores the option anyway.
const { promisify } = require('util');

const isOptions = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// The caller's options plus windowsHide, as a new object of the same kind: theirs may be shared between calls.
function hidden(options) {
  if (options.windowsHide !== undefined) return options;
  return Object.assign(Object.create(Object.getPrototypeOf(options)), options, { windowsHide: true });
}

// The arguments of one call, with windowsHide added where the options are (or would be).
//   spawn / spawnSync / execFileSync (file[, args][, options])
//   execFile                         (file[, args][, options][, callback])
// `callback`: this function takes one, so a function may stand where the options would be.
// `nullIsNone`: null options mean "none" (execFile, execFileSync); spawn refuses null, and still must.
function withHide(args, { callback = false, nullIsNone = false } = {}) {
  const out = Array.from(args);
  const second = out[1];
  // Where the options go: second when the argument list was left out, else third.
  let at;
  if (Array.isArray(second) || second == null) at = 2;
  else if (isOptions(second) || (callback && typeof second === 'function')) at = 1;
  else return out; // not a call Node accepts: let Node say so
  const there = out[at];
  if (isOptions(there)) out[at] = hidden(there);
  else if (there === undefined || (there === null && nullIsNone)) {
    // With no argument list either, spawn(file) becomes spawn(file, undefined, options), which Node reads the same.
    while (out.length < at) out.push(undefined);
    out[at] = { windowsHide: true };
  } else if (callback && typeof there === 'function') out.splice(at, 0, { windowsHide: true });
  return out;
}

function wrap(original, shape) {
  const wrapped = function (...args) { return original.apply(this, withHide(args, shape)); };
  // Same name and length, and whatever else hangs on the function.
  const own = Object.getOwnPropertyDescriptors(original);
  delete own.prototype; delete own[promisify.custom];
  Object.defineProperties(wrapped, own);
  // util.promisify(execFile) is a function of its own that Node (and Electron's asar support) hangs on
  // execFile, and it calls the original: without one here, promisify would fall back to its plain form,
  // which resolves with stdout alone instead of { stdout, stderr }. It takes no callback.
  const promised = original[promisify.custom];
  if (typeof promised === 'function') {
    Object.defineProperty(wrapped, promisify.custom, { enumerable: false, configurable: true, writable: true,
      value: function (...args) { return promised.apply(this, withHide(args, { nullIsNone: shape.nullIsNone })); } });
  }
  return wrapped;
}

const SHAPES = {
  spawn: {},
  spawnSync: {},
  execFile: { callback: true, nullIsNone: true },
  execFileSync: { nullIsNone: true }
};

const INSTALLED = Symbol.for('spritz.win-hide-children');

function install(cp = require('child_process')) {
  if (cp[INSTALLED]) return cp; // once: a second layer would do nothing, but it would be a second layer
  for (const [name, shape] of Object.entries(SHAPES)) {
    if (typeof cp[name] === 'function') cp[name] = wrap(cp[name], shape);
  }
  Object.defineProperty(cp, INSTALLED, { value: true });
  return cp;
}

module.exports = { install };
