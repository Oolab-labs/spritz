# Spritz

**Play almost any video on your Mac or PC, and send it to your TV at the best quality the TV can take.**

**[Download](https://oolab-labs.github.io/spritz/download/)** for Mac or Windows · [Website](https://oolab-labs.github.io/spritz/) · [User guide](./docs/user-guide.md) · [Troubleshooting](./docs/troubleshooting.md)

![A film playing in Spritz](./site/assets/player.webp)

> Status: `2.0.0-rc.22` (release candidate), for macOS 27+ on Apple Silicon, and as a beta for 64-bit Windows 10 and 11. Read [Status & known limitations](#status--known-limitations) before relying on it.

## What it does

- **Plays practically any file**: HEVC, AV1, HDR, several audio tracks and subtitles, with no codecs to look for.
- **Sends it to your TV** over Google Cast (Chromecast), DLNA or, from a Mac, AirPlay, with nothing to install on the TV.
- **Converts only what has to change.** A TV that can play the original 4K HDR file gets it untouched. If only the sound is a
  problem, only the sound is converted.
- **Opens links and torrents you supply**, and plays them while they download.
- **Remembers where you were**, and the audio and subtitle language you use for a series.
- **Keeps to itself.** No account, no telemetry, and your files are never uploaded. [What it does contact, and when](./docs/privacy.md).

## Install

### On a Mac

**You need a Mac with an Apple chip (M1 or newer) and macOS 27 or later.** To check, open the Apple menu → **About This Mac**: the
chip should start with "Apple M", and macOS should be 27 or higher. Spritz does not run on a Mac with an Intel processor.

**Download:** open the [download page](https://oolab-labs.github.io/spritz/download/) on your Mac, and the newest version starts
downloading. You do not need an account. Open the file, and drag **Spritz** to Applications. (Every version, with checksums, is on
the [releases page](https://github.com/Oolab-labs/spritz/releases).)

**Opening it the first time.** macOS blocks Spritz, because Apple has not checked it (that takes a paid developer account, which
this project does not have). To allow it:

1. Open Spritz once and close the warning.
2. Open **System Settings → Privacy & Security** and scroll down to Security.
3. Click **Open Anyway** next to Spritz, and confirm with your password or Touch ID.

If you are used to Terminal, this does the same:

```sh
xattr -dr com.apple.quarantine /Applications/Spritz.app
```

These steps follow Apple's documentation. They have not been tried on a Mac that has never run Spritz, so if yours differs, please
open an issue.

### On Windows (beta)

**You need a PC with 64-bit Windows 10 or 11.** The Windows version is a beta: it has been tried on very few PCs, and some things
the Mac app does are missing. [What works and what doesn't yet](./docs/windows.md).

**Download:** open the [download page](https://oolab-labs.github.io/spritz/download/) on your PC, and the installer starts
downloading. You do not need an account. If your browser says the file isn't commonly downloaded, choose **Keep**.

**Running the installer.** Windows stops it with a blue window, "Windows protected your PC", because the installer is not signed
(that takes a paid certificate, which this project does not have). To go on:

1. Click **More info**.
2. Click **Run anyway**.

Spritz then installs without questions, for your Windows account only, and opens. It does not ask for an administrator password.

**The first time it opens,** Windows Firewall asks whether Spritz may use your network. Allow it on **private networks**. Without
that your TV cannot fetch the film from your PC, and casting fails. You can change the answer later in **Windows Security →
Firewall & network protection → Allow an app through firewall**.

**To update,** download the newest installer and run it. It replaces the old copy and keeps your settings and history. **To remove
Spritz,** open **Settings → Apps**, find Spritz and choose **Uninstall**.

The rest of this page was written for the Mac. On a PC it is the same, with one exception: Windows has no AirPlay.

The installer has been installed, run over an older copy and removed on a test machine. Nobody has yet gone through the two
warnings on a PC that never had Spritz, so if yours differs, please open an issue.

## Watch something on your TV

1. Put your computer and the TV on the same network.
2. Drag a film onto Spritz and wait until it plays. If **Resume from…** shows and you want to carry on from there, press it now, before you pick the TV.
3. Press the **cast button** in the player controls.
4. Pick your TV. It can be listed more than once: the small text under its name says how the film gets there. For a 4K or HDR film,
   pick the one that says **DLNA · original**. For an Apple TV, click **AirPlay** (Mac only). Not sure? Take the first one with your TV's
   name, or see [Which row do I pick?](./docs/user-guide.md#which-row-do-i-pick)

**Will my TV work?** Probably, if it is a smart TV from LG, Samsung, Sony, Vizio, TCL or Philips, or has a Chromecast or an Apple TV
connected. Spritz uses what these already have built in. It has only been tested on one LG TV, so others may behave differently.

No TV in the list? See [Troubleshooting](./docs/troubleshooting.md#no-tv-shows-up).

## Spritz Receiver for LG webOS

An optional app for LG TVs. It lets you change the audio language, subtitles and episodes from the TV's remote, and carry on a
film you had started from the TV's own home screen. It is not in
LG's store: installing it takes a free LG developer account, and LG removes it when the developer session runs out.
[How to install and pair it](./docs/lg-tv-app.md).

## Status & known limitations

Spritz is a release candidate, built and tested by one person on one Mac and one LG TV, so other TVs may behave differently.
The Windows version is a beta that has run on one PC. The ones to know about:

- **Pick a TV only once the new film plays on the Mac**, or the TV can get the film that was open before.
- **AirPlay is 1080p without HDR.** Use DLNA for 4K and HDR.
- **An episode you had already begun starts from the beginning, and your place in it is lost,** when a series moves on to it on Google Cast, DLNA or AirPlay.
- **After a pause on Google Cast, Play on the TV's remote can go wrong.** Once in five tries the film waited about 45 seconds, and
  the place Spritz showed was about a minute too far on.
- **Spritz Receiver changes Dolby sound to AAC.** DLNA sends it as it is.
- **On Windows, Spritz can stay running after its window is closed.** If an update or an uninstall says it is still running, end it
  in Task Manager.
- **Intel Macs are not supported.**

[The full list](./docs/known-problems.md) has everything known so far.

## Build & run from source

[Building Spritz](./docs/building.md) has the steps, and [Contributing](./CONTRIBUTING.md) says how to send a change. Bug reports
and test results from other TVs and PCs are very welcome; for the Windows beta there is a
[short report form](https://github.com/Oolab-labs/spritz/issues/new/choose). Report security problems [privately](./SECURITY.md).

## Acceptable use

Spritz is a player and a compatibility layer. It has no catalog, no index, no search,
no recommendations and no built-in sources, and it will not acquire that. Everything it
opens is something you pointed it at.

**Spritz is for** your own files and recordings, media you have bought or licensed,
material that is public domain or Creative Commons, content distributed freely by its
rights holder, and anything else you have the right to play — on whichever screen in
your home you prefer.

**Spritz is not for** obtaining or distributing copyrighted material you have no right
to, and it includes nothing to help you do that. It also does not circumvent DRM or
copy protection, and no such capability will be added.

You are responsible for what you open with it and for complying with the law where you
live. That responsibility is not transferred by this notice — see
[Disclaimer](#disclaimer).

## License

Spritz is free software, licensed under the **GNU General Public License, version 3
or later (GPL-3.0-or-later)**. See [`LICENSE`](./LICENSE) for the full text and
[`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md) for the licenses of all bundled
and linked third-party components.

The app carries all of them (**Help → Show Licenses in Finder**). Spritz includes GPL builds of FFmpeg and libmpv; their source is
attached to each release as `Spritz-<version>-corresponding-source.tar`, and for the Windows app as
`Spritz-<version>-windows-corresponding-source.tar`. [More about that](./docs/releasing.md#gpl-binaries-and-corresponding-source).

## Disclaimer

Spritz is a **personal media player**. It does **not** host, provide, distribute,
recommend, index, or endorse any copyrighted content. Spritz does not include or
ship any media, torrents, magnet links, streams, or content catalogs.

Any media you open, stream, download, or cast with Spritz comes from sources **you
supply**. **You are solely responsible** for ensuring you have the right to access,
play, and distribute that content, and for complying with all applicable laws and
the terms of any service you use. The authors and contributors of Spritz accept no
responsibility or liability for how the software is used.

Spritz is provided "as is", without warranty of any kind, as set out in the GPL-3.0
license.

### DMCA / copyright contact

Spritz hosts no content, so there is nothing to take down from this software. If you
believe this **repository** itself contains material that infringes your copyright,
please open an issue and we will respond promptly.

## A note on Soda Player

Spritz is an independent project, written in the spirit of the classic **Soda
Player**. Spritz is **not affiliated with, endorsed by or sponsored by Soda Player or
Rocketeer Studios Limited**, and contains **no Soda Player source code or assets** — all
Spritz code and artwork is original. Soda Player's observable behaviour (for example
timeouts and which ffmpeg options it uses) was studied while building Spritz, and some
of Spritz's choices follow from it.

"Soda Player" and all other product names, logos, and brands referenced here are the
property of their respective owners and are used for identification purposes only.
Their use does not imply any affiliation with or endorsement by them.

## Acknowledgements

Built on the shoulders of [mpv](https://github.com/mpv-player/mpv),
[FFmpeg](https://ffmpeg.org), [WebTorrent](https://webtorrent.io),
[Electron](https://electronjs.org), and [Anime4K](https://github.com/bloc97/Anime4K).
See [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md) for the full list.
