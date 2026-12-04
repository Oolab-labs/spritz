## Spritz 2.0.0-rc.18 (pre-release)

A Mac media player (libmpv) that casts to your TV, plus an optional **Spritz Receiver** app for LG webOS TVs.
**This is a release candidate, tested by one person on one Mac and one TV.** Please read the caveats.

**This release is mainly security fixes. If you use Spritz Receiver, update the Mac app first, then the TV.**
Receiver 0.6.0 refuses Spritz rc.17 and older (the TV shows *Update Spritz on your Mac*). The new Mac app still
works with an older receiver, but the TV is only protected once it runs 0.6.0.

### Download
- **Mac app** — `Spritz-2.0.0-rc.18-arm64.dmg` (Apple Silicon, **macOS 27+**). Open it and drag Spritz to Applications.
  Builds are **ad hoc signed and not notarized**, so macOS blocks the first launch. Either run
  `xattr -dr com.apple.quarantine /Applications/Spritz.app` in Terminal, or try to open it and then use
  **System Settings → Privacy & Security → Open Anyway**. Full steps: [README → Install](https://github.com/Oolab-labs/spritz#install).
- **TV app** — `com.spritz.receiver_0.6.0_all.ipk`, also inside the Mac app (Devices → *Show the TV installer
  in Finder*). Installing it needs LG **Developer Mode** on the TV and the webOS CLI; developer sessions
  expire. Details in the README under *Spritz Receiver for LG webOS*. Devices flags a TV still on 0.5.x.
- `Spritz-2.0.0-rc.18-corresponding-source.tar` — the source of the GPL and LGPL components (see *Source and licences*).
- `SHA256SUMS` — verify your downloads.

### What was tested
The packaged rc.18 candidate with Spritz Receiver 0.6.0, on an LG 55NANO80T6A (webOS 24), driven from the Mac
and the TV's web inspector (not by a person holding the remote), except the AirPlay picker, which a person clicked:
- **Updating in the wrong order:** with the Mac still on rc.17, installing receiver 0.6.0 kept the TV's pairing.
  The TV showed *Update Spritz on your Mac* through repeated reconnects, and rc.17 listed the TV as offline and
  could not cast to it.
- **Then updating the Mac:** rc.18, installed from the DMG over rc.17, reconnected with the existing pairing and no
  code. Devices showed receiver 0.6.0 with no warning.
- **Forget and pair again:** the TV waited for *Get a new code*, and the new code paired the same TV with no
  duplicate entry.
- **Spritz Receiver:** a torrent MP4 with two embedded subtitle tracks; both appeared and the French track showed the
  right line after seeking. A dropped connection mid-film re-authenticated and the TV kept playing without
  reloading. Local file: starts at the Mac's position, seeks, stops.
- **Google Cast:** start, seek, Stop. **DLNA:** plays (from 0:00, see *Known problems*). **AirPlay:** local file,
  picked from the macOS picker, plays on the TV.
- **Local playback and torrents:** hardware decoding with no dropped frames; a torrent from a local seeder played
  through. Magnet auto-paste and the Open dialog's last folder work.
- The bundled GPL and LGPL binaries are byte-identical to rc.17's (ignoring code signatures).
- Not re-run for this release: a torrent from the public swarm, Google Cast drop-and-reconnect, and AirPlay Stop.

### New since rc.17
**Security**
- **A device on your network could pass itself off as a paired TV.** The Mac's check of a TV's pairing could be
  satisfied without the TV's credential. Fixed.
- **The TV now checks the Mac as well (receiver 0.6.0).** Before, Spritz Receiver obeyed, and reported what it
  was playing to, anything on the network that reached it. Now the Mac has to prove it holds the TV's pairing
  each time they connect, and until it does the TV ignores it.
- **A crafted DLNA device description could freeze the app** for seconds at a time. Descriptions are now read in
  linear time, and ones over 64 KB are ignored.
- **After Forget on the Mac, the TV no longer pairs again by itself.** It says the Mac no longer accepts it and
  waits; choose *Get a new code* on the TV to pair again.

**Other changes**
- **Requires macOS 27.** rc.18 is the first build that declares this, so older macOS now refuses to open it
  instead of opening and failing to play. The bundled media libraries need macOS 27.
- **Electron 45.6.1** (was 42, which no longer gets security fixes).
- **The Open dialog starts in the last folder you used.** Spritz now remembers that folder itself, in a new
  local file (`last-open-dir.json` in Spritz's data folder, holding only that folder's path); nothing leaves your Mac.
- **Magnet auto-paste** arrives a moment after the Open URL box opens instead of with it, and never replaces
  something you have started typing.
- **Under the hood:** torrent code that no longer did anything was removed; two dependency advisories were cleared
  (`ws`, and `cross-spawn`, whose problem only affects Windows); the package check now refuses a bundled
  binary that needs a newer macOS than the app declares.

### Known problems (full list in the README)
- **Private torrents are also announced to Spritz's own list of public trackers**, not only to the trackers
  inside the torrent. Don't use Spritz for private-tracker torrents until this is fixed.
- Not notarized. YouTube formats may be missing (no JavaScript runtime bundled for `yt-dlp`).
- **After Stop, the TV stays on its AirPlay screen** until you quit Spritz or leave AirPlay with the TV remote.
  This is how macOS keeps AirPlay connections; playback itself has stopped.
- When casting starts or AirPlay hands over, the TV can start a few seconds before where you were (it repeats
  them rather than stalling) or start early and then jump to the right place.
- **Google Cast:** the LG sometimes closes Spritz's Cast connection mid-film, for a reason not yet known. Spritz
  reconnects, which can restart the picture once or twice at the same spot.
- **DLNA** casts can start from the beginning rather than where you were.
- **Closing the window without quitting disconnects Spritz Receiver** until you quit and reopen Spritz. The TV may
  then need *Search again*, and once its *Can't find Spritz* box stayed on screen after it had reconnected. Quit
  Spritz instead of closing the window while you use the receiver.
- **Quitting Spritz during a receiver cast** leaves the TV paused where it was; reopening Spritz does not pick it up.
- **Not yet verified:** the first-launch steps on a Mac that has never run Spritz, a very large remux from a cold
  start, an HDMI freeze seen once during development, and picture and sound staying aligned by eye over a whole film.
- Receiver and casting were tested on one TV only; other Chromecasts and AirPlay receivers were not.

### Source and licences
GPL-3.0-or-later. The bundled ffmpeg is a GPL build, so the app conveys GPL and LGPL code. The source of those
components, at the exact versions inside this release, is attached here as
`Spritz-2.0.0-rc.18-corresponding-source.tar`: the upstream archives, the Homebrew build recipe for each
library, an index and checksums. These components are unchanged since rc.17. Spritz's own source is this
repository. The licence texts are inside the app (Help → *Show Licenses in Finder*). See the README section
*GPL binaries and corresponding source*.
