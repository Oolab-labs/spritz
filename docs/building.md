# Building Spritz

This is for the Mac. For Windows, see [Windows](windows.md#build-it-from-source). To publish a build, see [Releasing](releasing.md).

## Requirements

- macOS 27+ on Apple Silicon (arm64). The bundled media libraries are built for the Mac that builds the app, and that is macOS 27; it has not been run on anything older
- [Node.js](https://nodejs.org) 22.12 or newer and npm (Electron's installer needs it; CI uses 22)
- [Homebrew](https://brew.sh) — to provide `libmpv`, `ffmpeg` and `yt-dlp`
- To package a `.dmg` as well: LG's webOS CLI (`npm i -g @webos-tools/cli`, for the TV app's `.ipk`) and the standalone `yt-dlp_macos` binary (see [Packaging](#packaging))

## Build & run from source

This repository is **source-only**. The GPL media binaries (`libmpv`, `ffmpeg`,
`ffprobe`) and the compiled native `*.node` addons are **not** committed (see
[GPL binaries and corresponding source](releasing.md#gpl-binaries-and-corresponding-source)); you build or install them locally.

Prerequisites: macOS 27+ on Apple Silicon, [Homebrew](https://brew.sh),
[Node.js](https://nodejs.org) 22.12+, and the Xcode command-line tools
(`xcode-select --install`) for the Objective-C++ addons.

```sh
# 1. Get the source
git clone https://github.com/Oolab-labs/spritz.git
cd spritz

# 2. Media libraries and build tools
brew install mpv ffmpeg yt-dlp nasm pkg-config

# 3. JS dependencies. npm 11.19 and later skip packages' install scripts by default,
#    which leaves Electron's binary undownloaded; fetch it explicitly.
npm install
node node_modules/electron/install.js

# 4. Build the three native addons (libmpv render, AirPlay, Now Playing).
#    Compiles against the Electron version in package.json — not your system Node —
#    because the addons load inside Electron and the ABIs differ.
npm run rebuild

# 5. Run it
npm start
```

Check your work with `npm test` (unit tests, no TV or media files required) and
`npm run lint`.

Keep `node_modules` a real directory, installed from this checkout's own lockfile. A
symlink to another checkout's `node_modules` makes electron-builder drop most of the npm
dependencies from the package without failing; `npm run dist` now refuses such a build
(the package check walks the dependencies inside `app.asar`).

## The bundled ffmpeg is not Homebrew's

HDR→SDR tone mapping depends on the `zscale` (libzimg) and `tonemap` filters, and the Homebrew
`ffmpeg` formula ships without `zscale`. Spritz asks ffmpeg which filters it has the first time it
needs them, so a Homebrew ffmpeg gives you a **working player with tone mapping silently absent**:
HDR casts look flat. That is a degraded build, not a broken one, and it is easy to mistake for a bug.

The recipe below also builds `libass` into ffmpeg. Spritz does not use ffmpeg's libass filters today
(the Mac player draws styled subtitles through libmpv), but the shipped build has them and `test/ffmpeg-capabilities.test.js` expects them.

To get the build Spritz ships, make ffmpeg with both libraries and make it self-contained:

```sh
brew install libass zimg x264 x265 dav1d libvpx opus lame svt-av1

curl -LO https://ffmpeg.org/releases/ffmpeg-8.1.1.tar.xz && tar xf ffmpeg-8.1.1.tar.xz
cd ffmpeg-8.1.1
./configure --extra-cflags="-I/opt/homebrew/include" --extra-ldflags="-L/opt/homebrew/lib" \
  --enable-gpl --enable-version3 --enable-pthreads \
  --enable-libass --enable-libzimg --enable-libfreetype --enable-libfribidi \
  --enable-libx264 --enable-libx265 --enable-libsvtav1 --enable-libdav1d --enable-libvpx \
  --enable-libopus --enable-libmp3lame \
  --enable-videotoolbox --enable-audiotoolbox --enable-neon \
  --enable-openssl --disable-ffplay --disable-doc --disable-libxcb --disable-xlib
make -j$(sysctl -n hw.ncpu)
cd ..

# Copy the binaries plus every Homebrew dylib they need, rewriting the load paths so
# the result runs on a machine without Homebrew. Fails loudly if anything is missed.
./build/bundle-dylibs.sh /tmp/ffstage ffmpeg-8.1.1/ffmpeg ffmpeg-8.1.1/ffprobe
```

`--disable-libxcb` matters: configure otherwise detects X11 and drags in seven
libraries a macOS media player has no use for.

Put the result in `bin/` at the repository root. That directory is deliberately not in
git — it holds build outputs, not source — and `npm run dist` copies it to
`Contents/Resources/bin/`, which is where the app looks at runtime. When running from
source (`npm start`) the app ignores `bin/` and uses Homebrew's `/opt/homebrew/bin/ffmpeg`
(then `/usr/local/bin`, `/usr/bin` and `PATH`), so test a custom ffmpeg in a packaged build. `npm test` includes
`test/ffmpeg-capabilities.test.js`, which asserts the filters are present and that no
`/opt/homebrew` path survived relocation. It looks at `/Applications/Spritz.app` first and `bin/`
second, so with Spritz installed it checks the installed copy, not the one you just built.

## The mpv addon needs the same treatment

`native/mpv` links `libmpv`, and a freshly built `mpv_render.node` points straight at
`/opt/homebrew/opt/mpv/lib/libmpv.2.dylib`. That works on the machine that built it and
nowhere else, so a `.dmg` shipped without this step launches to an immediate failure on
any Mac without Homebrew mpv:

```bash
npm run rebuild
./build/bundle-dylibs.sh /tmp/mpvstage native/mpv/build/Release/mpv_render.node
cp -R /tmp/mpvstage/ native/mpv/build/Release/
```

The script picks the reference base from the file's extension — `@loader_path` for a
`.node`, because a loadable module is loaded by Electron rather than run, and
`@executable_path` would resolve against Electron's own directory instead of the addon's.
`otool -L` on the result should show no `/opt/homebrew` entries.

## Testing casting on a real TV

Iterate with `npm start`; for a packaged check, build with `npm run dist` and install the
result. **Never edit inside an installed `.app`**: the packaged app only loads its signed
`app.asar` (the `onlyLoadAppFromAsar` and asar-integrity fuses in `package.json`), and an
unsigned modification breaks the signature, after which macOS silently revokes the Local
Network grant — which looks exactly like cast discovery being broken.

Installing or re-signing a new build can also drop that grant on its own. If discovery goes
completely quiet (zero devices) while the TV answers from Terminal, toggle **System
Settings → Privacy & Security → Local Network** off and on for Spritz, then quit (⌘Q) and
relaunch it. Always quit and relaunch after installing a new build: a running instance
keeps the old code in memory and gives a false pass.

Before blaming the code for a cast failure, check the TV is actually there. The LG sleeps,
moves its DLNA port on reboot and changes IP on DHCP renewal, and each of those looks like
a regression. ICMP `ping` is unreliable on webOS, so probe TCP:

```sh
TV=192.168.1.x   # the TV's current IP
for p in 8008 8009 7000; do
  nc -z -G 2 -w 2 "$TV" $p && echo "$p OPEN" || echo "$p closed"
done
curl -s -m 8 "http://$TV:8008/setup/eureka_info?options=detail" | head -c 200; echo
```

Awake and castable: at least one of 8008/8009 open and the `curl` returns JSON with a
`name` field. All closed, or `curl` hangs: the TV is asleep (wake it, wait ~20 s, re-probe)
or has moved IP (`arp -a | grep -i lg`, or `dns-sd -B _googlecast._tcp`). Eureka answers
but the DLNA device is missing from the list: webOS moved its UPnP port; restart Spritz to
rediscover it by SSDP.

## Packaging

To produce a distributable `.app`/`.dmg`: `npm run dist` (electron-builder is a dev
dependency). Before it starts, put the standalone [`yt-dlp_macos`](https://github.com/yt-dlp/yt-dlp/releases)
binary at `bin/yt-dlp` (`chmod +x`, and check it against the release's `SHA2-256SUMS`), and install
LG's webOS CLI (`npm i -g @webos-tools/cli`). `npm run dist` then packages the TV app
(`build/package-receiver.js`, which needs `ares-package`), collects the licences, and runs
`build/preflight-dist.js`, which
refuses to package a tree that would produce an app only this machine can run — no
`bin/ffmpeg`, an addon still linked to `/opt/homebrew`, missing entitlements. Each
refusal names the command that fixes it. It exists because none of those failures are
visible at build time: electron-builder will cheerfully produce a `.dmg` with no ffmpeg in
it, and the result works perfectly until someone else opens it. After electron-builder,
`build/verify-package.js` checks the finished app. If you redistribute a build bundling the GPL
`ffmpeg`/`libmpv` binaries, you must also carry the corresponding-source offer described
in [Releasing](releasing.md#gpl-binaries-and-corresponding-source).
