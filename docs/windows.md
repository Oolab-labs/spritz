# Spritz on Windows (beta)

**The Windows version is a beta.** It is for Windows 10 and 11 (64-bit Intel/AMD, x64). Few PCs have run it, so expect rough edges, and please [say what you find](https://github.com/Oolab-labs/spritz/issues). The installer is unsigned. The rest of the documentation describes the Mac app; on a PC it is the same except where this page says otherwise.

## Install it

Open the [download page](https://oolab-labs.github.io/spritz/download/) on your PC. The [README](../README.md#on-windows-beta) has the steps, with the two warnings Windows shows on the way and how to get past them. In short: **More info → Run anyway** on the blue "Windows protected your PC" window, then allow Spritz on **private networks** when Windows Firewall asks.

## What is there, by design

- Playing files, links and torrents with libmpv, as on the Mac, drawn with Direct3D 11.
- Casting over Google Cast and DLNA, and to [Spritz Receiver](lg-tv-app.md), with the same code as on the Mac.
- A per-user installer (no administrator prompt). It offers Spritz for the video types the Mac app opens, except `.ts`, which on a PC is usually a TypeScript file, and for `.torrent` files. `magnet:` and `spritz:` links are registered by Spritz itself when it starts.

## What has been checked, and how

- **The video surface, on a Windows runner** (GitHub's Windows Server 2025 machine, which has no graphics card). There the video addon builds with Visual Studio and loads in Electron, a film plays, and reading the screen shows the film where the window is clear, the window's own controls over the film, and half-clear parts blended. The picture follows the window when it changes size; pause and seek work, and the film goes and comes back with the window when it is minimized and restored.
- **The unit test suite** runs on a Windows runner on every change that touches the app. It needs neither the addon nor a TV.
- **The installed app, on a Windows runner.** The same CI job builds the installer, checks its files, installs it, starts Spritz, plays a film, installs over the old copy and uninstalls.
- **One real PC** (Windows 10 22H2, Intel UHD 620 graphics), by a person: the home screen, playback, the controls, and casting to a TV over **DLNA** worked.
- **Google Cast from that PC to one Android TV Chromecast**, and DLNA to one Samsung TV, by script (December 2026, short films). Films that have to be sent as a live stream sometimes stick on that Chromecast in the first second; Spritz notices and gets them going again. The Samsung does not play VP9 films over DLNA, and Spritz says so.

## What nobody has done yet

- **Install the released installer on a real PC.** The PC above ran builds made on it, and the test machine has no
  graphics card and no TV. If you are the first, please [say how it went](https://github.com/Oolab-labs/spritz/issues/new/choose).
- **Cast to a real TV from Windows with Spritz Receiver**, or to any other Google Cast device than the one above.
- Cast a full-length film from Windows, or an HDR film or 5.1 sound, with somebody watching and listening.
- Try it on Windows 11, on NVIDIA or AMD graphics, on an HDR screen or with more than one monitor.
- Try magnet links on a PC where another torrent program already has them.

## What does not exist on Windows

- **AirPlay.** Spritz's AirPlay is macOS's own; Windows has none.
- **Now Playing and the keyboard's media keys.**
- **Teletext and Japanese broadcast (ARIB) subtitles** in recordings of TV programmes. The ffmpeg and libmpv built for Windows have no decoder for them.
- **Hardware-accelerated conversion.** When a film has to be converted for a TV, the Mac uses its video hardware (VideoToolbox). On Windows FFmpeg's software encoders do it, which is slower and keeps the processor busy.
- **A signed installer.** Windows SmartScreen warns about a program it does not know.

## Windows Firewall

Spritz listens on your network so that a TV can fetch the film from your PC. The first time it starts, Windows Firewall asks whether to allow Spritz on private networks. Allow it. If you refuse, a TV cannot fetch anything and casting fails without saying why; the choice can be changed in **Windows Security → Firewall & network protection → Allow an app through firewall**. (That path is Windows' own.)

## Build it from source

**First, ffmpeg and libmpv.** They are our own build, because whoever passes them on has to offer their exact source. Take the `windows-media` file of a [CI run](https://github.com/Oolab-labs/spritz/actions/workflows/ci.yml) for the same source (you need to be signed in to GitHub) and unpack it into `vendor\win-media\`. Or build them on Ubuntu 24.04, which can be WSL, in a clone of this repository; it takes about half an hour:

```sh
sudo apt-get install g++-mingw-w64-x86-64-posix gcc-mingw-w64-x86-64-posix mingw-w64-tools nasm ninja-build cmake autoconf automake libtool pkg-config gperf pipx
pipx install meson==1.9.1 && export PATH="$HOME/.local/bin:$PATH"
build/windows-media/build.sh ~/windows-media vendor/win-media
```

The first folder is where it works. Give an empty one when the script has changed.

For the app you need Windows 10 or 11 (x64), [Node.js](https://nodejs.org) 22+, Git, and what node-gyp needs to compile the video addon: Visual Studio 2022 or its Build Tools with the *Desktop development with C++* workload, and Python 3.

```sh
git clone https://github.com/Oolab-labs/spritz.git
cd spritz

# 1. JS dependencies, without their install scripts (the project's own is written for a Unix shell);
#    then the two things those scripts would have fetched.
npm ci --ignore-scripts
npm rebuild node-datachannel
node node_modules/electron/install.js

# 2. Puts libmpv and ffmpeg from vendor\win-media in place, and downloads yt-dlp, checked against its
#    SHA-256 (build/win-deps.json). They go to vendor\mpv and bin\, which are not in git.
npm run fetch:win

# 3. The video addon, against the Electron version in package.json.
npm run rebuild:win

# 4. Run it
npm start
```

Steps 1 to 3 are what the CI job runs; it then tests the built app, not `npm start`. `npm test` is written for a Unix shell; on Windows use `npm run test:win`. To build the installer, install LG's webOS CLI (`npm i -g @webos-tools/cli`) and run `npm run dist:win`: it packages the TV app, draws the icon, collects the licences, checks the inputs, builds `dist\Spritz-<version>-windows-x64-setup.exe` and checks the result (`build/verify-package-win.js`).

## Licences

ffmpeg, libmpv and yt-dlp are GPL programs. Their licences are in the package, and [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) lists every part of them. Whoever passes a Windows build on has to pass on, or offer, the source too: `node build/windows-source.js` makes that file, and the CI job keeps it as `windows-corresponding-source`.
