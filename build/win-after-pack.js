'use strict';

// Windows only: called by electron-builder once the app's files are in place (build/app-uuid.js, the
// afterPack hook in package.json, hands a Windows build to this file).
//
// The libmpv-2.dll that build/windows-media/build.sh makes has no Vulkan in it, and then this does nothing.
// It is for one that has: such a file names vulkan-1.dll, the Vulkan loader, in its import table, and Windows
// must find that before it will load libmpv at all, although Spritz draws with Direct3D 11 and never asks for
// Vulkan. Windows has no vulkan-1.dll of its own. Graphics drivers install one, so it is there on most PCs
// and missing in a virtual machine, on a PC still using Microsoft's basic display driver, and wherever no
// driver brought it. A package that counts on it plays on the PC that built it and opens to a player that
// plays nothing elsewhere, which is the mistake the Mac build made with Homebrew's libraries.
//
// Electron ships the same loader, but beside its own executable. The addon loads libmpv with
// LOAD_WITH_ALTERED_SEARCH_PATH (native/mpv/win/mpv_addon_win.cc, LoadMpv), and with that flag Windows looks
// for what libmpv needs beside libmpv first and then in its own folders; the executable's folder is not in
// the documented order. So a copy of Electron's file is put beside libmpv-2.dll, the one place that is
// certain. It is the Khronos loader, already in the package and covered by Chromium's licence page, and
// what a program sees of it is the stable Vulkan interface, which is why this build of it can stand in for
// a driver's.
//
// build/verify-package-win.js checks the result: a package whose libmpv still needs a DLL that is neither
// beside it nor part of Windows is refused.

const fs = require('fs');
const path = require('path');
const { peInfo } = require('./pe');

const LOADER = 'vulkan-1.dll';

// Where things are inside a packaged Windows app (dist/win-unpacked).
function layout(appOutDir) {
  const mpvDir = path.join(appOutDir, 'resources', 'app.asar.unpacked', 'vendor', 'mpv');
  return { mpvDir, libmpv: path.join(mpvDir, 'libmpv-2.dll'), electronLoader: path.join(appOutDir, LOADER) };
}

// Returns what it did, as { copied, why }: the hook prints it and the tests read it. It never throws for a
// package it cannot help: the package check reports that package, with everything else wrong in it.
function bundleVulkanLoader(appOutDir) {
  const at = layout(appOutDir);
  if (!fs.existsSync(at.libmpv)) return { copied: false, why: 'libmpv-2.dll is not in the package' };
  let needsIt;
  try { needsIt = peInfo(at.libmpv).imports.some((n) => n.toLowerCase() === LOADER); }
  catch (e) { return { copied: false, why: 'libmpv-2.dll could not be read (' + e.message + ')' }; }
  if (!needsIt) return { copied: false, why: 'this libmpv-2.dll does not import it' };
  if (!fs.existsSync(at.electronLoader)) return { copied: false, why: 'Electron has none beside its executable to copy' };
  fs.copyFileSync(at.electronLoader, path.join(at.mpvDir, LOADER));
  return { copied: true, why: 'libmpv-2.dll imports it and Windows has none of its own' };
}

async function afterPackWin(context) {
  const r = bundleVulkanLoader(context.appOutDir);
  console.log(LOADER + (r.copied ? ' copied beside libmpv-2.dll: ' : ' NOT copied beside libmpv-2.dll: ') + r.why);
}

module.exports = { afterPackWin, bundleVulkanLoader };
