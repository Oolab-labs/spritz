## Spritz 2.0.0-rc.21 (pre-release)

A Mac media player (libmpv) that casts to your TV, plus an optional **Spritz Receiver** app for LG webOS TVs.
**This is a release candidate, tested by one person on one Mac and one TV.** Please read the caveats.

**This release is about watching on a TV: picking up where you left off, knowing what's going on, and what
happens when the TV stops or goes away.** There was no public rc.20; everything planned for it is here too, so
these notes cover everything since rc.19. It comes with a new TV app, **Spritz Receiver 0.6.2**. **Update both.**
Mac and TV still work with the other's previous version, but most of the new TV features need rc.21 on the Mac.

### Download
- **Mac app** — `Spritz-2.0.0-rc.21-arm64.dmg` (Apple Silicon, **macOS 27+**). Open it and drag Spritz to Applications.
  Builds are **ad hoc signed and not notarized**, so macOS blocks the first launch. Either run
  `xattr -dr com.apple.quarantine /Applications/Spritz.app` in Terminal, or try to open it and then use
  **System Settings → Privacy & Security → Open Anyway**. Full steps: [README → Install](https://github.com/Oolab-labs/spritz#install).
  `Spritz-2.0.0-rc.21-arm64-mac.zip` is the same app as a zip; most people want the `.dmg`.
- **TV app** — `com.spritz.receiver_0.6.2_all.ipk`, attached here and also inside the Mac app
  (Devices → *Show the TV installer in Finder*). Installing it over 0.6.1 keeps the TV's pairing.
  **Devices** does not flag a TV still on 0.6.1, so update it yourself.
- `Spritz-2.0.0-rc.21-corresponding-source.tar` — the source of the GPL and LGPL components (see *Source and licences*).
- `SHA256SUMS` — verify your downloads.

### What was tested
<!-- TODO before publishing: fill in from the packaged-build LG checklist (rc.21 build + TV app 0.6.2). -->
**Not yet run on this build.** This section is filled in from the checklist on the packaged build before release.

Already checked on an LG webOS TV (2024 model), on development builds as each change was made:
- TV app 0.6.2 with a Mac build from `main` (Dec 17): *You stopped here* and **Resume** starting a torrent on the
  TV at the right place; subtitle timing from the remote, carried to the next episode and from the Mac to the TV;
  the track sheet on a 34-subtitle release; the debug overlay; the TV naming the Mac.
- With TV app 0.6.1: the subtitle language kept between episodes in both directions, *You stopped here* while a
  torrent is still starting, no buffering spinner on the Mac while the TV plays, a TV playback error that brings
  the film back to the Mac, and a Google Cast start while the Spritz TV app is open.

- rc.21 build 2 (packaged, Dec 21): a torrent seeked near its end on the Spritz TV app ends and Up Next plays the
  next episode; with **Get ready for Resume on the TV** on, Resume played after 5 seconds.

- rc.21 build 10 (packaged, Dec 22): build 9 plus two changes. A film counts as finished once its credits start, so the
  TV offers the next episode instead of the credits. And a *Next episode* button comes up when the credits start, on the
  TV and on the Mac. The button was checked on the LG on a development build, with a made-up season and without the
  physical remote. The packaged build has not been run yet.

- rc.21 build 9 (packaged, Dec 22): build 8 plus two fixes for changing episodes on the TV. The old episode's stream
  stays open until the new one is on the TV, so *Can't play* no longer appears in between; and an episode that can't be
  opened says *Didn't start*, with its name and why. Both were checked on the LG on a development build, with test files
  and without the physical remote. The packaged build has not been run yet.

- rc.21 build 8 (packaged, Dec 22): build 7 plus the new TV player (one bar, four icons, one card at a time for
  subtitles, audio, episodes and settings), subtitle size and colours chosen on the TV, the name of the Mac that isn't
  answering, and seven fixes for dropped connections, stopping and changing episodes. The player and the fixes were each
  checked on the LG on development builds, with simulated drops and without the physical remote. Not yet run as a whole.

- rc.21 build 7 (packaged, Dec 22): build 6 plus an answer for every request from the TV. The TV says what the Mac is
  doing, why it said no or failed, and offers Cancel when it is slow; Resume waits for a film that is still opening; and
  a TV asking for the film or show the Mac is playing takes it over. Checked on the LG, except Stop while the next
  episode is starting.

- rc.21 build 6 (packaged, Dec 21): build 5 plus picking an episode on the Ready screen when the offer changed, a
  *You stopped here* card that no longer waits on a slow folder, the stalled-download card leaving the remote to the
  Episodes list, Stop while the next episode is starting, and log lines for the wait, buffering and pauses. Not yet
  run on a TV.

- rc.21 build 5 (packaged, Dec 21): build 4 plus the torrent-pack Episodes list (checked on the LG with a
  season pack), one-line rows in that list, and six fixes from a code review of the new TV features: *left Spritz*
  no longer sticks after Home, the Episodes list gives way to the connection screens, *Starting…* only when the pick
  was sent, and the episode list and CH+/CH− after the playing item is removed from the queue. Not yet run as a whole.

- rc.21 build 4 (packaged, Dec 21): not yet run as a whole; its new parts were each checked on the LG on development
  builds (episode keys and both Episodes lists on a three-file folder, the launch timing, *the TV left Spritz* when
  another app opened). Not run: Home, input switching and sleep; the screensaver itself.

- rc.21 build 3 (packaged, Dec 21): the new picker with one and with three audio tracks; the seek, connected and
  Up next animations; *You stopped here* disappearing once its film is gone; and a real torrent stall: the card
  offers **Keep waiting** and **Stop** after a minute, and **Stop** brings the film back to the Mac.

Not run on the TV: AirPlay, the Magic Remote pointer, the Forget and connection screens, and 4K HDR.

### New on the TV (Spritz Receiver 0.6.2)
Marked *(Mac)* where the TV also needs rc.21 on the Mac; with an older Mac the TV simply doesn't show them.

**Picking up where you left off**
- **You stopped here:** the TV's ready screen offers the last film you watched on it, with a frame from where you
  stopped, plus **Resume** and **Start over**. While a torrent is still starting it says so, instead of offering
  the film again. *(Mac)*
- **Up next:** after an episode ends, the ready screen offers the next one in the folder or season pack. *(Mac)*
- A film resumed on the Mac and sent straight to the TV starts at the resume point, not at 0:00. *(Mac)*
- **Episodes:** during a film, an **Episodes** button beside Audio & subtitles lists every episode in the season
  pack, queue or folder; OK plays one, and the film keeps playing until it arrives. The *You stopped here* card also
  gets **Episodes**, a full list that opens on the episode you stopped in (folders of local files and torrent
  season packs). *(Mac)*
- **CH+ / CH−** on the remote: press once to see the next or previous episode, again to play it. *(Mac)*
- If the film offered on *You stopped here* is no longer on the Mac, the card says so instead of doing nothing. *(Mac)*

**Knowing what's going on**
- **A stalled torrent shows a card** with the download rate and number of sources. After a minute with nothing
  arriving it offers **Keep waiting** and **Stop**. *(Mac)*
- **HDR10 or SDR and the resolution** (4K, 1080p, 720p) show for a few seconds at the start and in the controls. *(Mac)*
- New notices: *Press OK to play* when the TV won't start a film by itself, *Couldn't resume at 42:10*, and
  *Switching to Japanese audio…*.
- **The TV names your Mac**, for example *Connected to Kenny's MacBook Pro*. *(Mac)*
- **When the TV leaves Spritz** (another app, Home, another input), the Mac says so at once instead of showing a
  film still playing; if the TV closes the app, the film comes back to the Mac with *The TV left Spritz*. *(Mac)*
- **Faster launch:** the ready screen and *You stopped here* are readable at once instead of after a 2.5 s
  animation, and a remote press during the launch acts instead of only skipping it.
- The TV's screensaver now dims only Spritz's controls when a film is paused, not the picture.

**Subtitles and audio**
- **A new, quieter audio & subtitles picker:** a narrow panel on the right while the film keeps playing. It lists
  language names only, such as *English [CC]* or *Chinese (Simplified)*: Off and your languages first, then every
  other language A–Z. Your languages are the TV's language and the last two you picked. The list wraps, so
  **Subtitle timing** is two presses from the top. The Audio column only appears when there is more than one audio
  track.
- **Subtitle timing from the remote:** Subtitles → Subtitle timing, then Left or Right moves subtitles 0.1 s at a time;
  Back undoes, OK keeps. For files on your Mac the change is remembered for the show's folder and shared with the
  Mac. *(sharing: Mac)*
- **The subtitle and audio language you pick, on the Mac or on the TV, is kept for the next episode** of the
  same show. *(Mac)*
- Unnamed tracks are numbered (*Track 4*), and the picker opens on Subtitles.

**Connection screens**
- Instead of *Connecting…* forever: *{Mac} removed this TV* or *{Mac} doesn't know this TV*, with
  **Pair again** and **Change Mac**. If this happens during a film, a card appears and the film keeps playing.
- *Update Spritz Receiver on this TV* when the Mac is newer; *Spritz can't take another TV right now* when the
  Mac is full, connecting by itself once a place frees *(Mac)*.
- *Update Spritz on your Mac* no longer offers **Pair again**, which would have thrown away a working pairing.

**Smaller things**
- Long file names wrap instead of being cut off before the episode number.
- *Can't play* has a **Back** button and says what to do next.
- **Magic Remote:** hovering highlights a button; clicking the progress bar seeks there, with a time tip.
- Using the remote counts as activity for *Still watching?*.

### New on the Mac since rc.19
**Picking up where you left off**
- **Resuming a torrent on the Spritz TV app now works late in a film.** It used to give up after a minute and
  nothing reached the TV.
- **On Google Cast, resuming or seeking in a torrent starts where you were**, not 10 to 25 seconds earlier, also
  when you seek again straight after a seek.
- **DLNA casts start where you were**, not at the beginning. This includes torrents: the TV can now also seek
  inside a torrent that is still downloading, so its own scrubber works. If a TV has trouble with that, quit
  Spritz and start it from Terminal with `SPRITZ_TORRENT_SEEK=0 /Applications/Spritz.app/Contents/MacOS/Spritz` to turn it off for that session.
- **Google Cast: if the TV kept subtitles on from your last cast**, the next film no longer restarts from the beginning.
- **Casting a second film to the same DLNA TV within a few seconds** no longer jumps it to where the first film was.
- **New setting, off by default: Get ready for Resume on the TV.** When the TV offers a torrent to resume, Spritz
  starts fetching from that point in the background, so Resume starts sooner. It uses your connection and disk
  while the offer is on screen.

**Starting a cast**
- **Google Cast while the Spritz TV app is open:** the TV takes about 20 seconds to switch to its Cast app. Spritz
  used to give up after 12 seconds, decide the TV was asleep and try again, and the cast failed. It now waits.
- **Spritz TV app:** the Mac no longer shows a buffering spinner over a film the TV is already playing.
- **Get ready for Resume on the TV** now also fetches the parts Spritz reads to find where to start. On the test TV,
  Resume played after 2 seconds instead of 24.

**When the TV stops or goes away**
- **Spritz TV app: if the TV can't play the film** (for example *Format error*), the film comes back to the Mac,
  paused, with *The TV couldn't play it*. The Mac used to stay on *Playing on webOS TV*.
- **Spritz TV app:** if the TV is switched off or loses Wi-Fi, after about two minutes the film comes back to the
  Mac, paused, with *Lost contact with the TV*. If the TV comes back sooner, it carries on.
- **Spritz TV app: pressing Stop while the TV is away now sticks:** a TV that comes back is not sent the film again.
- **DLNA:** if the TV stops playing, or you press Home on it while it plays a file stored on your Mac (not a
  torrent), the film comes back to the Mac. The Mac used to stay on *casting* with a frozen clock.
- **Google Cast:** a torrent that stops downloading mid-film no longer looks like the film ended, so your place
  is kept and Up Next doesn't appear.
- **Spritz TV app, torrents: the TV now notices when the film ends**, so Up Next appears. It used to wait on the
  last second for good, on every torrent that played to its end.
- **Spritz TV app, torrents:** when nothing has arrived for a minute, the waiting card now offers **Keep waiting**
  and **Stop**. A trickle of data from no one used to keep resetting the minute.
- **DLNA:** Spritz no longer stops keeping track of the TV when one of its replies arrives cut off, and no longer
  shows a false *the TV rejected the file* after you've already moved on.
- **DLNA: a TV switched off and on while Spritz is open is listed once** in the cast menu. It used to get a new
  row each time, and only the newest worked.

**Privacy**
- **Private torrents only talk to their own trackers.** A `.torrent` file flagged private used to be announced to
  Spritz's own list of public trackers too, which told them you had it and could break a private tracker's
  rules. Now it is announced only to the trackers inside it. A magnet link carries no private flag, so open
  private torrents from their `.torrent` file.

**Smaller fixes**
- **Subtitles cut short on a slow torrent** (Google Cast) are fetched again when you turn them back on.
- **SponsorBlock** no longer applies one video's skips to the next one.
- With debug logging on, Google Cast now logs what the connection did before the TV dropped it and each position
  Continue Watching saves, to track down the two Google Cast problems listed below.

### Known problems (full list in the README)
- **Google Cast:** the LG sometimes closes Spritz's Cast connection mid-film. Spritz reconnects, which can
  restart the picture once or twice at the same spot, and on a bad run it can repeat. Not understood yet.
- **Google Cast:** Continue Watching has sometimes saved the wrong place, or none, for a film cast to the TV.
  Not reproduced on demand.
- **Google Cast while the Spritz TV app is open** takes about 20 seconds to start (the TV switching apps).
- **Subtitle timing set on the TV is not remembered for torrents**, only for files on your Mac.
- **On a film with many subtitle tracks, Timing is hard to reach on the TV:** it is the last row and the list
  doesn't wrap. It only appears while a subtitle is on.
- **A magnet link for a private torrent** is still announced to Spritz's public trackers before its details
  arrive. Use the `.torrent` file.
- **AirPlay, resuming a torrent partway through:** the TV waits while Spritz prepares the film from the beginning
  up to your place (about a minute at 5 MB/s), and it can then start about 25 seconds early. Local files are not
  affected.
- **Spritz TV app, resuming a torrent without Get ready for Resume:** Resume takes about half a minute on a cold
  torrent, and positions and subtitles can be a few seconds early for that film if its start couldn't be found in time.
- **On Google Cast, AirPlay and DLNA, Up Next and *Still watching?* show on the Mac only.** On the Spritz TV app
  they show on both.
- **A torrent that stops downloading during a Google Cast cast** leaves the TV waiting with no message.
- **DLNA, torrents: pressing Home on the TV** leaves the Mac on *casting*. Press Stop on the Mac.
- **A subtitle file added while a film is on AirPlay** is not offered on the TV; subtitles inside the film are.
- Not notarized. YouTube formats may be missing (no JavaScript runtime bundled for `yt-dlp`).
- **After Stop, the TV stays on its AirPlay screen** until you quit Spritz or leave AirPlay with the TV remote.
- When casting starts or AirPlay hands over, the TV can start a few seconds before where you were.
- **Holding an arrow key on the TV remote** jumps once when you let go, but on a busy TV it can jump once or twice
  more on the way.
- **A Mac on Wi-Fi and Ethernet at once** can hand a TV an address it cannot reach. Use one connection.
- **A season pack larger than your free disk space** can stop partway: episodes already watched stay on disk
  until you close the torrent.
- The TV app's debug overlay shows *Dropped frames 0 of 0* on the LG, which reports no frame counts.
- **Not yet verified:** the first-launch steps on a Mac that has never run Spritz; DLNA seeking in a torrent
  that many other people are downloading; a very large film that has to be repackaged for the TV, played straight
  after Spritz starts; a frozen picture over HDMI seen once during development; AirPlay reporting *Cannot Decode*
  once when started partway through a film; and picture and sound staying aligned by eye over a whole film.
- Receiver and casting were tested on one TV only; other Chromecasts and AirPlay receivers were not.

### Source and licences
GPL-3.0-or-later. The bundled ffmpeg is a GPL build, so the app conveys GPL and LGPL code. The source of those
components, at the exact versions inside this release, is attached here as
`Spritz-2.0.0-rc.21-corresponding-source.tar`: the upstream archives, the Homebrew build recipe for each
library, an index and checksums. Spritz's own source is this repository. The licence texts are inside the app
(Help → *Show Licenses in Finder*). See the README section *GPL binaries and corresponding source*.
