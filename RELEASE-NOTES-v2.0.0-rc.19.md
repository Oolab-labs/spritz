## Spritz 2.0.0-rc.19 (pre-release)

A Mac media player (libmpv) that casts to your TV, plus an optional **Spritz Receiver** app for LG webOS TVs.
**This is a release candidate, tested by one person on one Mac and one TV.** Please read the caveats.

**This release brings a new look for the TV app, Up Next between episodes, and a round of fixes.** Spritz
Receiver 0.6.1 talks to the Mac exactly as 0.6.0 did, so you can update the Mac app and the TV app in either
order. If you are still on rc.17 or receiver 0.5.x, update the Mac first (see the rc.18 notes).

### Download
- **Mac app** — `Spritz-2.0.0-rc.19-arm64.dmg` (Apple Silicon, **macOS 27+**). Open it and drag Spritz to Applications.
  Builds are **ad hoc signed and not notarized**, so macOS blocks the first launch. Either run
  `xattr -dr com.apple.quarantine /Applications/Spritz.app` in Terminal, or try to open it and then use
  **System Settings → Privacy & Security → Open Anyway**. Full steps: [README → Install](https://github.com/Oolab-labs/spritz#install).
- **TV app** — `com.spritz.receiver_0.6.1_all.ipk`, also inside the Mac app (Devices → *Show the TV installer
  in Finder*). Installing it needs LG **Developer Mode** on the TV and the webOS CLI; developer sessions
  expire. Details in the README under *Spritz Receiver for LG webOS*. Installing it over 0.6.0 keeps the pairing.
- `Spritz-2.0.0-rc.19-corresponding-source.tar` — the source of the GPL and LGPL components (see *Source and licences*).
- `SHA256SUMS` — verify your downloads.

### What was tested
Tested on the packaged build (installed from the DMG on an Apple Silicon Mac) with an LG webOS TV (2024 model) on
Spritz Receiver 0.6.1:
- Two-episode folders through to the end over the Spritz TV app (MP4 and MKV) and over Google Cast: Up Next appears
  on the Mac, the countdown sends the next episode to the same TV, Cancel ends on Replay, and the last episode
  ends on Replay.
- An episode whose first keyframe is late (1.4 s) plays from the start and after the previous episode.
- Resuming an MKV on the TV, switching audio track and turning subtitles on mid-film; no leftover subtitle on
  the next film.
- Quitting Spritz mid-film (the TV says so and Back goes home), and reopening it (the TV reconnects in about
  12 seconds).
- Continue Watching resumes, "Paused here" after a TV session, Forget asks first, Settings works from the
  keyboard.
- Picture and sound stay in sync on the built-in speakers, on AirPods, and when switching between them.
- Torrents: a film's first 15 seconds downloaded at 72–81 Mbit/s on public swarms.

Known: after an MKV plays on the Spritz TV app, the next MP4 started mid-film on the TV can skip about 7 seconds
at its start while the TV recovers. Fix planned for the next release.

### New since rc.18
**On the TV (Spritz Receiver 0.6.1)**
- **A new look.** A calm home screen, new playback controls, and one sheet for audio and subtitles. The logo
  is now the same bubbles as the Mac app's icon.
- **No more seconds of the wrong scene at the start.** Some films (mostly `.mkv`) used to play 7–8 seconds from
  further into the film, with sound, before jumping to where you asked. The TV now shows its loading ring
  until the film is at the right place; the same after changing the audio track.
- **A subtitle line no longer stays stuck on screen** after its film ends, over the next film or the error screen.
- **Reconnects in seconds** after the Mac app restarts (it took about 45).
- **No accidental unpairing.** The ready screen no longer has a *Pair again* button that two stray remote presses
  could trigger. *Pair again* and *Change Mac* now appear only when the TV has refused a Mac.
- **The TV notices when a film ends**, so the next episode starts. Films the Mac converts as they play used
  to sit on a blank screen at the end, and the series stopped there.
- **Some films no longer freeze at 0:00 on the TV.** A film that does not open on a full picture could freeze
  when played from the beginning; the TV now notices and starts it two seconds in.
- **If you quit Spritz on the Mac mid-film**, the TV now says *Spritz stopped* and how to play it again,
  instead of a *Playback error* that blamed the file.
- **Back asks before stopping a film**, and the pairing and address boxes put the remote's focus where you need it.

**Series and episodes**
- **Up Next:** before the next episode starts, a card names it and counts down, with *Play now* and *Cancel*.
  After three episodes in a row and 90 minutes with no key pressed on the Mac, it asks *Still watching?* and
  waits (Settings can turn that off). This works everywhere you play: on the Mac, Spritz Receiver, Google Cast,
  AirPlay and DLNA. When a TV is playing, the card is on the Mac.
- **The next episode stays on the TV** you were watching on: Spritz Receiver, Google Cast, AirPlay and DLNA.
- **Continue Watching** now really continues where you stopped, and each episode of a season pack keeps its own
  title, place and card.
- Playing a folder moves on only to the next episode of the **same series**, and stops on *Replay* at the end.

**Casting**
- **A film brought back from the TV stays paused on the Mac** and says where it was. This now also holds when
  you stop a film on the Spritz Receiver partway through after it had once finished on the Mac.
- **When a film finishes on the TV**, *Replay* plays it again in one press, and the Mac says *Finished on AirPlay*
  instead of showing a play button.
- While a cast starts, the Mac shows a moving icon for the kind of connection (LG, AirPlay or DLNA).
- **If you quit the TV app mid-film, the Mac notices** and lets go, rather than thinking the TV still has it.
- **Forget a TV now asks first.** It has left the cast menu, where one click removed the pairing, and is a proper
  button on the home screen.
- The cast menu no longer says *No video receivers found* under a TV that is ready; the *Don't see your TV?*
  help folds away once a TV is listed.
- **When a TV asks to pair**, the box for its code is at the top of the home screen, with the cursor in it.

**On the Mac**
- **Torrents download about four times faster.** Spritz now connects to other peers the ordinary way (TCP)
  instead of a gentler protocol that steps aside for all other traffic. On the same torrents, a film's first
  15 seconds came in at 72–81 Mbit/s instead of 16–31, and pictures appear about a second and a half sooner.
- The torrent speed badge stays hidden when the controls are hidden.
- **Easier-to-read blue buttons.** *Resume*, *Play now* and the other blue buttons use a deeper blue, so their
  white text stays readable, also on hover. Up Next counts down with a thin bar under *Play now* instead of
  filling the button behind its label.
- **Up Next shows long episode names on two lines**, so the episode number is no longer cut off, and its bar
  fills in step with the count, ending full.
- **Settings shows where you are when you use the keyboard:** Tab now rings each switch and menu,
  and stays inside Settings (and the other dialogs) until you close it.
- The Playback and View menus follow normal Mac conventions.
- Colours, greys, corners and text sizes are tidied into one consistent set (it looks the same, only more even).
- **Under the hood:** the release build refuses to ship a built-in component that is out of date with its source,
  and four TV-app style rules that were silently ignored now apply (one
  of them puts the *Spritz stopped* line in the normal text style).

### Known problems (full list in the README)
<!-- DRAFT: keep the private-torrent line unless #44 (necronehru) is merged with its guard and a test. -->
- **Private torrents are also announced to Spritz's own list of public trackers**, not only to the trackers
  inside the torrent. Don't use Spritz for private-tracker torrents until this is fixed.
- **Up Next and *Still watching?* show on the Mac, not on the TV.** While the card counts down, the TV shows its
  home screen. Keys pressed on the TV remote don't count as activity for *Still watching?*.
- Not notarized. YouTube formats may be missing (no JavaScript runtime bundled for `yt-dlp`).
- **After Stop, the TV stays on its AirPlay screen** until you quit Spritz or leave AirPlay with the TV remote.
- When casting starts or AirPlay hands over, the TV can start a few seconds before where you were.
- **Google Cast:** the LG sometimes closes Spritz's Cast connection mid-film. Spritz reconnects, which can
  restart the picture once or twice at the same spot.
- **DLNA** casts can start from the beginning rather than where you were.
- **Closing the window without quitting disconnects Spritz Receiver** until you quit and reopen Spritz. Quit
  Spritz instead of closing the window while you use the receiver.
- **Not yet verified:** the first-launch steps on a Mac that has never run Spritz, a very large remux from a cold
  start, an HDMI freeze seen once during development, and picture and sound staying aligned by eye over a whole film.
- Receiver and casting were tested on one TV only; other Chromecasts and AirPlay receivers were not.

### Source and licences
GPL-3.0-or-later. The bundled ffmpeg is a GPL build, so the app conveys GPL and LGPL code. The source of those
components, at the exact versions inside this release, is attached here as
`Spritz-2.0.0-rc.19-corresponding-source.tar`: the upstream archives, the Homebrew build recipe for each
library, an index and checksums. Spritz's own source is this repository. The licence texts are inside the app
(Help → *Show Licenses in Finder*). See the README section *GPL binaries and corresponding source*.
