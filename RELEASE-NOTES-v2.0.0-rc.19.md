## Spritz 2.0.0-rc.19 (pre-release)

A Mac media player (libmpv) that casts to your TV, plus an optional **Spritz Receiver** app for LG webOS TVs.
**This is a release candidate, tested by one person on one Mac and one TV.** Please read the caveats.

**This release brings a new look for the TV app, Up Next between episodes, and a round of fixes.** Spritz
Receiver 0.6.1 works with the rc.18 Mac app and receiver 0.6.0 works with this one, so you can update the Mac app
and the TV app in either order; the Up Next card on the TV needs both. If you are still on rc.17 or receiver 0.5.x, update the Mac first (see the rc.18 notes).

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
- The window's rounded top corners over a playing film, in and out of full screen and in the Mini Player, with
  one set of window buttons and the AirPlay icon in its place in the cast menu.
- Two-episode folders through to the end over the Spritz TV app (MP4 and MKV) and over Google Cast: Up Next appears
  on the Mac, the countdown sends the next episode to the same TV, Cancel ends on Replay, and the last episode
  ends on Replay. On the Spritz TV app the card also counts down on the TV, in step with the Mac; OK on the remote
  plays the next episode at once, and Back or *Cancel* stops on both.
- An episode whose first keyframe is late (1.4 s) plays from the start and after the previous episode.
- Resuming an MKV on the TV, switching audio track and turning subtitles on mid-film; no leftover subtitle on
  the next film.
- Quitting Spritz mid-film (the TV says so and Back goes home), and reopening it (the TV reconnects in about
  2 seconds). Closing the window and reopening it from the Dock (the TV reconnects within 8 seconds; the Mac's
  display may sleep while the window is closed and while a film is paused). After reopening, AirPlay to the TV
  works, and closing the window mid-download stops a torrent and removes what it had downloaded.
- On the TV: the *Connected* moment, the Up Next card rising in and lifting into the next title, and the seek
  ghost while Right is held. Stop saves the exact place, a Continue Watching card whose file was moved to the
  Trash disappears, and a film that finishes on the TV leaves the Mac's clock at the end.
- Continue Watching resumes, "Paused here" after a TV session, Forget asks first, Settings works from the
  keyboard.
- Picture and sound stay in sync on the built-in speakers, on AirPods, and when switching between them.
- Torrents: a film's first 15 seconds downloaded at 72–81 Mbit/s on public swarms.
- Mixed versions: this Mac app with receiver 0.6.0, and the rc.18 Mac app with receiver 0.6.1, cast and stop.
- Updating from rc.18 keeps the TV pairing, settings and Continue Watching places. A fresh profile starts
  cleanly, and the quarantined-download steps above work.
- A season pack (three episodes, seeded locally): switching episodes mid-film, three times in three seconds.
- An MKV on the Spritz TV app: switching between two audio tracks and two subtitle tracks from the Mac, with the
  subtitles in time. A DLNA cast.
- A 46-minute film on the Spritz TV app to its end: the TV stayed in step with the Mac, and Stop left no
  converter running and no display lock held.
- The new cast icons on Spritz Receiver, Google Cast and DLNA, an offline TV, and the hand-back note.

### New since rc.18
**On the TV (Spritz Receiver 0.6.1)**
- **Up Next on the TV.** When an episode ends, the TV shows the next one in a corner card over the last picture
  and counts down with the Mac. OK plays it now, Back cancels, and an answer on either side answers both.
- **A short launch animation:** the bubbles rise and settle into the logo. Any key skips it.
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
- **Small touches of motion:** a bubble rises from the status dot when the Mac connects, the Up Next card rises
  in and lifts away into the next film's title, and holding Left or Right shows where you will land before the
  TV jumps there (it used to seek on every key repeat). The TV now shows a film's name without its file extension. All of them skip when the TV asks for reduced motion.

**Series and episodes**
- **Up Next:** before the next episode starts, a card names it and counts down, with *Play now* and *Cancel*.
  After three episodes in a row and 90 minutes with no key pressed on the Mac, it asks *Still watching?* and
  waits (Settings can turn that off). This works everywhere you play: on the Mac, Spritz Receiver, Google Cast,
  AirPlay and DLNA. On the Spritz TV app the card shows on the TV too; on Google Cast, AirPlay and DLNA
  it is on the Mac.
- **The next episode stays on the TV** you were watching on: Spritz Receiver, Google Cast, AirPlay and DLNA.
- **Continue Watching** now really continues where you stopped, and each episode of a season pack keeps its own
  title, place and card.
- Playing a folder moves on only to the next episode of the **same series**, and stops on *Replay* at the end.

**Casting**
- **New cast icons.** One TV shape with a small badge for how you cast (AirPlay, Google Cast, DLNA or the
  Spritz TV app), so every row in the cast menu has an icon and they line up. An offline TV is dashed, a
  connection that failed last time is struck through, and the Cast button stays visible and lit while casting.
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

**Stability and speed**
About 70 fixes from a review of the whole app. Each has an automated test; the ones listed under *What was
tested* were also checked on the Mac and the TV, the rest were not.
- **Switching episodes in a season pack mid-film** no longer waits behind the rest of the old episode's download.
  A pack waiting in the file picker no longer starts downloading everything.
- **Next, Previous, the queue and drag-and-drop** no longer leave full screen or a *Replay* button on the new film,
  and the episode you leave keeps its exact place. Finished films no longer crowd Continue Watching.
- **Closing and reopening the window** keeps torrents, the TV connection and AirPlay working, and the Mac's
  display can sleep again when a film is paused or has ended.
- **Casting:** a failed cast hands the film back to the Mac, paused, with a note; picking a TV twice no longer
  reports a false *can't be cast*; subtitle choices made on the TV remote are no longer ignored after a
  restarted Cast load; a late DLNA answer can no longer start a TV you already stopped; and a torrent that is
  still fetching its index no longer reports the TV as *not responding*.
- **Spritz Receiver:** the TV keeps working after the Mac's address changes, a pairing prompt goes away when its
  TV disconnects, one bad subtitle line no longer ends that subtitle track for the rest of the film, and the TV
  redraws less when you move the Magic Remote.
- **No freezes on slow drives:** Continue Watching and its posters no longer stall the app while a sleeping or
  network drive answers. Online subtitle searches and downloads give up after 15 seconds instead of hanging.
- **Less work in the background:** converting for AirPlay pauses properly while you cast elsewhere, finished
  ffmpeg runs and dead torrents are cleaned up, and aborted TV requests no longer leave files open.
- **Mini Player** returns to a screen that still exists, and keeps *Float on Top* as you had it.
- **Rounded top corners.** The picture now reaches the top of the window, under rounded corners like the
  bottom ones, instead of stopping at a square edge.

### Known problems (full list in the README)
- **Private torrents are also announced to Spritz's own list of public trackers**, not only to the trackers
  inside the torrent. Don't use Spritz for private-tracker torrents until this is fixed.
- **On Google Cast, AirPlay and DLNA, Up Next and *Still watching?* show on the Mac only.** On the Spritz TV app
  they show on both. Keys pressed on the TV remote during a film don't count as activity for *Still watching?*;
  *Still watching?* on the TV was tested by automated tests only.
- Not notarized. YouTube formats may be missing (no JavaScript runtime bundled for `yt-dlp`).
- **After Stop, the TV stays on its AirPlay screen** until you quit Spritz or leave AirPlay with the TV remote.
- When casting starts or AirPlay hands over, the TV can start a few seconds before where you were.
- **Google Cast:** the LG sometimes closes Spritz's Cast connection mid-film. Spritz reconnects, which can
  restart the picture once or twice at the same spot.
- **DLNA** casts can start from the beginning rather than where you were.
- **Holding an arrow key on the TV remote** jumps once when you let go, but on a busy TV it can jump once or twice
  more on the way.
- **A Mac on Wi-Fi and Ethernet at once** can hand a TV an address it cannot reach. Use one connection.
- **A season pack larger than your free disk space** can stop partway: episodes already watched stay on disk
  until you close the torrent.
- **Not yet verified:** the first-launch steps on a Mac that has never run Spritz (a fresh profile and the
  quarantined-download steps were checked, on a Mac that had run it), a very large remux from a cold
  start, an HDMI freeze seen once during development, and picture and sound staying aligned by eye over a whole film.
- Receiver and casting were tested on one TV only; other Chromecasts and AirPlay receivers were not.

### Source and licences
GPL-3.0-or-later. The bundled ffmpeg is a GPL build, so the app conveys GPL and LGPL code. The source of those
components, at the exact versions inside this release, is attached here as
`Spritz-2.0.0-rc.19-corresponding-source.tar`: the upstream archives, the Homebrew build recipe for each
library, an index and checksums. Spritz's own source is this repository. The licence texts are inside the app
(Help → *Show Licenses in Finder*). See the README section *GPL binaries and corresponding source*.
