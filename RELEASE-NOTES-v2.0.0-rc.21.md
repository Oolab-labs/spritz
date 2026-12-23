## Spritz 2.0.0-rc.21 (pre-release)

A Mac media player (libmpv) that casts to your TV, plus an optional **Spritz Receiver** app for LG webOS TVs.
**This is a release candidate, tested by one person on one Mac and one TV.** Please read the caveats.

**This release is about watching on a TV: picking up where you left off, knowing what's going on, and what
happens when the TV stops or goes away.** There was no public rc.20; everything planned for it is here too, so
these notes cover everything since rc.19. It comes with a new TV app, **Spritz Receiver 0.7.0**. **Update both.**
Mac and TV still work with the other's previous version, but most of the new TV features need rc.21 on the Mac.

### Download
- **Mac app** — `Spritz-2.0.0-rc.21-arm64.dmg` (Apple Silicon, **macOS 27+**). Open it and drag Spritz to Applications.
  Builds are **ad hoc signed and not notarized**, so macOS blocks the first launch. Either run
  `xattr -dr com.apple.quarantine /Applications/Spritz.app` in Terminal, or try to open it and then use
  **System Settings → Privacy & Security → Open Anyway**. Full steps: [README → Install](https://github.com/Oolab-labs/spritz#install).
  `Spritz-2.0.0-rc.21-arm64-mac.zip` is the same app as a zip; most people want the `.dmg`.
- **TV app** — `com.spritz.receiver_0.7.0_all.ipk`, attached here and also inside the Mac app
  (Devices → *Show the TV installer in Finder*). Installing it over 0.6.1 keeps the TV's pairing.
  **Devices** flags a TV that is still on 0.6.1.
- `Spritz-2.0.0-rc.21-corresponding-source.tar` — the source of the GPL and LGPL components (see *Source and licences*).
- `SHA256SUMS` — verify your downloads.

### What was tested
<!-- TODO before publishing: run the LG checklist on the packaged build + TV app 0.7.0, then name the build here and move
     lines between the lists below as needed. Nothing below claims a run of the final build. -->
On one Mac and one LG webOS TV (2024 model), with local files and torrents:
- **Earlier packaged builds of this version** played episodes on the TV from start to end.
- **Each change was then checked on that TV as it was made**, with development builds: resuming and starting over,
  the player and its panels, subtitle timing, size and colours, changing episode in a folder and in a season pack, the
  *Next episode* button, a stalled torrent, a TV that drops off the network, and the Mac's answers with *Cancel*.
- **Checked with automated tests only:** two Macs in one home, wrong pairing codes, and moving a film from one screen
  to another while it plays (Spritz TV app, Google Cast, DLNA, AirPlay).
- **Not run on the TV:** AirPlay, the Magic Remote pointer, the *Forget* screens, and 4K HDR.

### New on the TV (Spritz Receiver 0.7.0)
Marked *(Mac)* where the TV also needs rc.21 on the Mac; with an older Mac the TV simply doesn't show them.

**The home screen: pick up where you left off**
- **The film you stopped in** is there when the TV app opens, with the time left, **Resume** and **Start over**. *(Mac)*
- **The other films and shows played on that TV** are in a row below it, up to eight. *Remove* takes one off the TV's
  list; its place stays on the Mac. To offer only the last film, turn off *Continue watching on the TV* in Settings. *(Mac)*
- **After an episode ends**, the home screen offers the next one in the folder or season pack. An episode counts as
  finished once its credits start, so the TV no longer offers you the credits. *(Mac)*
- If a film is no longer on the Mac, the TV says so instead of doing nothing. *(Mac)*
- **Stop on the TV** saves the exact place, also straight after a skip. *(Mac)*
- A film resumed on the Mac and sent straight to the TV starts at the resume point, not at 0:00. *(Mac)*

**A new player**
- **One bar and four icons:** subtitles, audio, episodes and settings. Each opens a panel on the right while the film
  keeps playing.
- **Episodes** lists the season pack, queue or folder; OK plays one, and the film keeps playing until it arrives. *(Mac)*
- **Next episode** comes up when the credits start, on the TV and on the Mac. *(Mac)*
- **CH+ / CH−** on the remote: press once to see the next or previous episode, again to play it. *(Mac)*
- **Play and Play/Pause** on the remote also work on the *You stopped here* and *Up next* screens.

**Knowing what's going on**
- **The TV says what your Mac is doing** with what you asked for: *Opening on your Mac…*, why it said no, or why it
  failed. **Cancel** stops it. *(Mac)*
- **One message at a time**, always in the same place, instead of up to three at once over the film.
- **A stalled torrent** shows the download rate and number of sources. After a minute with nothing arriving it offers
  **Keep waiting** and **Stop**. *(Mac)*
- **HDR10 or SDR and the resolution** (4K, 1080p, 720p) show for a few seconds at the start and in the controls. *(Mac)*
- **The TV shows your Mac's name**, and says which Mac isn't answering. *(Mac)*
- **When the TV leaves Spritz** (another app, Home, another input), the Mac says so at once instead of showing a
  film still playing; if the TV closes the app, the film comes back to the Mac with *The TV left Spritz*. *(Mac)*
- **Faster launch:** the home screen is readable at once instead of after a 2.5 s animation, and a remote press during
  the launch acts instead of only skipping it.
- The TV's screensaver now dims only Spritz's controls when a film is paused, not the picture.

**Subtitles and audio**
- **Short lists of languages**, such as *English* or *Chinese (Simplified)*: Off and your languages first, then every
  other language A–Z. Your languages are the TV's language and the last two you picked.
- **Size and colours** of the subtitles can be changed on the TV, with a sample to look at.
- **Timing from the remote:** Left or Right moves the subtitles 0.1 s at a time; Back undoes, OK keeps. For files on
  your Mac the change is remembered for the show's folder and shared with the Mac. *(sharing: Mac)*
- **The language you pick, on the Mac or on the TV, is kept for the next episode** of the same show. *(Mac)*
- Unnamed tracks are numbered (*Track 4*).
- **Changing the audio** keeps the Episodes button.

**Connection screens**
- Instead of *Connecting…* forever: *{Mac} removed this TV* or *{Mac} doesn't know this TV*, with
  **Pair again** and **Change Mac**. If this happens during a film, a card appears and the film keeps playing.
- *Update Spritz Receiver on this TV* when the Mac is newer; *Spritz can't take another TV right now* when the
  Mac is full, connecting by itself once a place frees *(Mac)*.
- *Update Spritz on your Mac* no longer offers **Pair again**, which would have thrown away a working pairing.

**Smaller things**
- One look for every screen: four text sizes, one kind of button, one kind of panel. The smallest text is larger.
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

- **Another film for the TV, or another screen for the film**, now moves it there: from one Spritz TV to another, and
  between the Spritz TV app, Google Cast, DLNA and AirPlay. The first screen lets go.
- **The same show takes over:** a TV that asks for the film or show the Mac is playing gets it.
- **A Google Cast that never starts, or gives up,** brings the film back to the Mac where it was.
- **New setting, off by default: Get the next episode ready.** While you watch an episode of a season pack, Spritz
  starts fetching the next one, so it starts sooner.

**When the TV stops or goes away**
- **Spritz TV app: if the TV can't play the film** (for example *Format error*), the film comes back to the Mac,
  paused, with *The TV couldn't play it*. The Mac used to stay on *Playing on webOS TV*.
- **Spritz TV app:** if the TV is switched off or loses Wi-Fi, after about two minutes the film comes back to the
  Mac, paused, with *Lost contact with the TV*. If the TV comes back sooner, it carries on.
- **Spritz TV app:** a film cancelled or finished while the TV was away no longer starts on it when it comes back.
- **With two Macs at home**, a TV goes back to its own Mac instead of staying with whichever answered first.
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

**Torrents**
- **Opening the same torrent again carries on from what was already downloaded.** Closing it used to throw everything
  away. The last torrent's files stay until you open another one or quit Spritz.
- **Somebody sharing a torrent could make Spritz run out of memory and close**, by claiming to have a part of the film
  that doesn't exist. Spritz now disconnects them.

**The window**
- **Messages show at the top of the window, on every screen.** Many couldn't be seen, on the home screen above all.
- **Settings and the list of files in a torrent fit the window**, down to the smallest size, and work with Tab, Return
  and Esc. The red, yellow and green buttons still work while one is open.
- **The AirPlay button** stays on its own row in the cast menu, and is never drawn on top of a dialog.

**Privacy**
- **Private torrents only talk to their own trackers.** A `.torrent` file flagged private used to be announced to
  Spritz's own list of public trackers too, which told them you had it and could break a private tracker's
  rules. Now it is announced only to the trackers inside it. A magnet link carries no private flag, so open
  private torrents from their `.torrent` file.

**Smaller fixes**
- **Five wrong tries on a pairing code** no longer leave the TV showing a code that can't work; it shows a new one.
- **Pairing works again** when another program had taken Spritz's discovery port and has let go of it.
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
