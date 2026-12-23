## Spritz 2.0.0-rc.21 (pre-release)

A Mac media player that casts to your TV, plus an optional **Spritz Receiver** app for LG webOS TVs.
**This is a release candidate, tested by one person on one Mac and one TV.** Please read the caveats.

**This release is about watching on a TV: picking up where you left off, knowing what's going on, and what
happens when the TV stops or goes away.** There was no public rc.20; everything planned for it is here too, so
these notes cover everything since rc.19. It comes with a new TV app, **Spritz Receiver 0.7.0**. **Update both.**
A new Mac app with the old TV app, or the other way round, is expected to keep working, but nobody tried either
pair on the TV. Most of the new TV features need rc.21 on the Mac.

### Download
- **Mac app:** `Spritz-2.0.0-rc.21-arm64.dmg` (Apple Silicon, **macOS 27 or later**). Open it and drag Spritz to
  Applications. The app is not signed with an Apple developer certificate and Apple has not checked it, so macOS
  blocks the first launch. Either run `xattr -dr com.apple.quarantine /Applications/Spritz.app` in Terminal, or try
  to open it, then go to **Privacy & Security** in System Settings and click **Open Anyway**. Full steps:
  [Install, in the README](https://github.com/Oolab-labs/spritz#install).
  `Spritz-2.0.0-rc.21-arm64-mac.zip` is the same app as a zip; most people want the `.dmg`.
- **TV app:** `com.spritz.receiver_0.7.0_all.ipk`. It is attached here, and the Mac app carries a copy: in the
  **Help** menu choose **Show Receiver Installer in Finder**. Putting it on a TV that has 0.6.1 should leave the
  pairing as it is. It did with an earlier test version of the TV app; it was not checked with 0.7.0 straight over
  0.6.1. **Devices** on the Mac marks a TV that still has 0.6.1, but only while Spritz Receiver is running on
  that TV.
- `Spritz-2.0.0-rc.21-corresponding-source.tar`: the source code of the open-source parts inside the app that have
  to be offered with it (see *Source and licences*).
- `SHA256SUMS`: checksums, to check that a download arrived whole.

### What was tested
<!-- BEFORE PUBLISHING: do these two things, then delete this comment.
     1. This section describes the check of 23 December 2026: packaged build 11 and TV app 0.7.0. If another
        build is published, run the LG checklist on that build and bring this section up to date.
     2. Four faults found in that check are not fixed in build 11. If the published build has a fix, change these:
        a. A TV picked while a film is still opening gets the film before. Remove the first entry under Known
           problems, and the two sentences about waiting in "Picking another screen". If the fix covers only the
           Spritz TV app, keep the entry for Google Cast, DLNA and AirPlay. Check whether the second entry (the
           film before goes on playing on the Mac) is fixed too.
        b. An episode begun before starts at 0:00. Change the Episodes, Next episode and CH+ / CH− lines under "A
           new player" to say it starts where you left it, and remove the entry under Known problems. Keep a line
           for Google Cast and DLNA unless the fix covers them.
        c. The exact place is not saved when an older place lies further on. Take the second sentence off the
           "Stop on the TV" line and remove the entry under Known problems.
        d. An audio language chosen during a cast is not kept. Make the line under "Subtitles and audio" say that
           subtitle and audio choices are both kept, and remove the entry under Known problems. -->
On one Mac and one LG webOS TV (2024 model). The films were short clips made for the test. The torrents were test
torrents sent by a second program on the same Mac, not torrents from the internet.
- **This release as you download it, together with TV app 0.7.0.** The check was on 23 December 2026. On the
  Spritz TV app: Resume; Stop and coming back later; the player with its panels; the language and the timing of
  subtitles; a change of audio; *Next episode* and *Up next*; a change of episode, in a season pack and in a
  folder; a torrent that stalls; *Cancel*; Spritz frozen on the Mac; a broken connection between TV and Mac; the TV
  leaving Spritz for its browser; and Spritz quit in the middle of a film. A film was also moved, while playing,
  from the Spritz TV app to DLNA and back, and to Google Cast and back. One short 4K HDR10 clip was played. The TV
  labelled it 4K HDR10; no one looked at whether its colours were right.
- **How it was done.** No hand touched the remote or the Mac. A script sent the TV its key presses and worked the
  Mac, often by calling the app's own functions and not by clicking. The connection was broken by a test program
  placed between TV and Mac; the TV was never switched off or taken off Wi-Fi. Leaving Spritz was done with a
  developer command, not with the remote. Nearly all checks ran with Spritz's diagnostic log switched on. The checks
  that failed are under *Known problems*.
- **Tried on that TV only with earlier test builds, not with this release:** the size and colours of subtitles, and
  the two *Get ready* settings. Those builds were never published.
- **Tried only in tests on the Mac, with no TV:** wrong pairing codes, and a home with two Macs.
- **Not tried on the TV:** AirPlay, including a film moved to or from it; a film moved from Google Cast to DLNA or
  back; a second Spritz TV; the Magic Remote pointer; the screens for a TV that was removed, that the Mac does not
  know, or that finds the Mac full; an HDR film that Spritz had to convert (*Shown in SDR*); the Home button on the
  remote; a TV really switched off or off Wi-Fi; a Mac asleep; and installing 0.7.0 over 0.6.1.

### New on the TV (Spritz Receiver 0.7.0)
Marked *(Mac)* where the TV also needs rc.21 on the Mac. With an older Mac those either stay hidden or have no effect.

**The home screen: pick up where you left off**
- **The film you stopped in** is there when the TV app opens, with the time left, **Resume** and **Start over**. *(Mac)*
- **Films and shows played on that TV before** are in a row below it: up to eight in all, the first one included.
  *Remove* takes one off the TV's list; its place stays on the Mac. To offer only the last film, turn off *Continue
  watching on the TV* in Settings. *(Mac)*
- **After an episode ends**, the home screen offers the next one in the folder or season pack. An episode counts as
  finished once its credits start, so the TV does not offer you the credits. *(Mac)*
- If a film is no longer on the Mac, the TV says so instead of doing nothing. *(Mac)*
- **Stop on the TV** saves the exact place, also straight after a skip. One case where it does not yet is under
  *Known problems*: a film opened on the Mac that had a place saved further on. *(Mac)*
- A film resumed on the Mac and sent straight to the TV starts at the resume point, not at 0:00. *(Mac)*

**A new player**
- **One bar with two to four icons.** Settings and subtitles are always there. Audio shows for a film with two or
  more audio tracks, episodes when there are several files to pick from. Each opens a panel on the right while the
  film keeps playing.
- **Episodes** lists the season pack, queue or folder; OK plays one, and the film keeps playing until it arrives.
  If you had begun that episode before, it starts from its beginning all the same; see *Known problems*. *(Mac)*
- **Next episode** comes up when the credits start, on the TV and on the Mac. If Spritz can't find the credits, it
  comes up one minute before the end, or for something shorter than ten minutes in its last tenth. An episode begun
  before starts from its beginning here too. *(Mac)*
- **CH+ / CH−** on the remote: the first press names the next or previous episode. Press again within 4 seconds and
  it plays, from its beginning. *(Mac)*
- **Play and Play/Pause** on the remote also work on the *Up next* screen and, with rc.21 on the Mac, on *You
  stopped here*.

**Knowing what's going on**
- **The TV says what your Mac is doing** with what you asked for: *Opening on your Mac…*, why it said no, or why it
  failed. **Cancel** stops it. From the home screen you can cancel straight away. During a film, when you change
  episode, Cancel shows after 15 seconds; pressing it ends the film and brings up the home screen. *(Mac)*
- **One message at a time**, always in the same place, instead of up to three at once over the film.
- **A stalled torrent** shows the download rate and number of sources. After a minute with nothing arriving it offers
  **Keep waiting** and **Stop**. *(Mac)*
- **An HDR film is announced** for a few seconds when it starts: *HDR10*, or *Shown in SDR* if Spritz converted it.
  *(Mac)* In the controls, a film of that size is labelled 4K, 1080p or 720p, and an HDR film is labelled HDR10, or
  as converted to SDR.
- **The TV shows your Mac's name**, and says which Mac isn't answering. *(Mac)*
- **When the TV leaves Spritz** and goes to another app, the Mac says so at once instead of showing a film still
  playing. If the TV closes Spritz, the film returns to the Mac. The note there mostly reads *The TV left Spritz*;
  once it read *The TV stopped*. This was tried with the TV's browser only. *(Mac)*
- **Faster launch:** the home screen is readable at once. It used to appear after an animation of more than 2
  seconds. A remote press during the launch acts instead of only skipping it.
- The TV's screensaver is now set to dim Spritz's controls, not the picture, while a film is paused. That is the
  setting LG's guide gives; what the TV then does was not looked at.

**Subtitles and audio**
- **Short lists of languages**, such as *English* or *Chinese (Simplified)*: Off and your languages first, then every
  other language from A to Z. Your languages are the TV's language and the last two you picked.
- **Size and colours** of the subtitles can be changed on the TV, with a sample to look at.
- **Timing from the remote:** Left or Right moves the subtitles 0.1 s at a time; Back undoes, OK keeps. For files on
  your Mac the change is remembered for the show's folder and shared with the Mac. *(the remembering and the sharing
  need the Mac)*
- **Your subtitle choice carries over to the next episode** of the same show, whether you made it on the Mac or on
  the TV. That goes for a language and for *Off*. Audio is different. A language chosen during a cast is not kept;
  see *Known problems*. One chosen on the Mac ahead of the cast should be kept; that was seen in a test on the Mac,
  not on the TV. *(Mac)*
- A track without a name gets a number, for example *Subtitle 4* or *Audio 1*.

**Connection screens**
- Instead of *Connecting…* forever, the TV names your Mac and says that it *removed this TV* or *doesn't know this
  TV*, with **Pair again** and **Change Mac**. During a film it shows a card instead, with **Not now** and **Pair
  again**, and the film keeps playing.
- *Spritz can't take another TV right now* when the Mac is full. The TV connects by itself once a place frees. *(Mac)*
- *Update Spritz Receiver on this TV* is for a later Spritz on the Mac that this TV app can no longer talk to.
  Nothing in this release brings it up.
- *Update Spritz on your Mac* no longer offers **Pair again**, which would have thrown away a working pairing.

**Smaller things**
- One look for every screen: four text sizes, one kind of button, one kind of panel. The smallest text is larger.
- Long file names wrap instead of being cut off before the episode number.
- *Can't play* has a **Back** button and says what to do next.
- **Magic Remote:** hovering highlights a button; clicking the progress bar seeks there, with a time tip.
- Pressing keys on the remote tells *Still watching?* that you are there. *(Mac)*

### New on the Mac since rc.19
**Picking up where you left off**
- **Resuming a torrent on the Spritz TV app now works late in a film.** It used to give up after a minute and
  nothing reached the TV.
- **On Google Cast, resuming or seeking in a torrent starts where you were**, not 10 to 25 seconds earlier, also
  when you seek again straight after a seek.
- **DLNA casts start where you were**, not at the beginning. This includes torrents: the TV can now also seek
  inside a torrent that is still downloading, so the TV's own progress bar works. If a TV has trouble with that, quit
  Spritz and start it from Terminal with `SPRITZ_TORRENT_SEEK=0 /Applications/Spritz.app/Contents/MacOS/Spritz` to turn it off for that session.
- **Google Cast: if the TV kept subtitles on from your last cast**, the next film no longer restarts from the beginning.
- **Casting a second film to the same DLNA TV within a few seconds** no longer jumps it to where the first film was.
- **New setting, off by default: Get ready for Resume on the TV.** It acts in one case: the film at the front of the
  TV's home screen is one episode of a season pack, you opened that pack from a magnet link, and the Mac is not
  playing anything. Spritz then downloads the part around your place ahead of time, so Resume starts sooner. Single films
  and `.torrent` files get nothing from it. If you never press Resume, the download stops after ten minutes; until
  then it uses your connection and disk. On the test TV, Resume then played after 2 to 5 seconds, not after about
  half a minute. Those times are from earlier test builds, not from this release.

**Starting a cast**
- **Google Cast while the Spritz TV app is open:** the TV takes about 20 seconds to switch to its Cast app. Spritz
  used to give up after 12 seconds, decide the TV was asleep and try again, and the cast failed. It now waits.
- **Spritz TV app:** the Mac no longer shows a buffering spinner over a film the TV is already playing.
- **Picking another screen while a film plays moves the film there:** from one Spritz TV to another, and between
  the Spritz TV app, Google Cast, DLNA and AirPlay. The first screen lets go. One exception, an MKV going from the
  Spritz TV app to AirPlay, is under *Known problems*. A different film that you open on the Mac does not go to the
  TV by itself: the TV stops and the Mac plays it. Wait until it plays on the Mac, then pick the TV again. Picking
  the TV sooner can send it the film before; see *Known problems*.
- **The same show takes over:** a TV that asks for the film or show the Mac is playing gets it.
- **A Google Cast that never starts, or gives up,** brings the film back to the Mac where it was.
- **New setting, off by default: Get the next episode ready.** For season packs. When the whole of the episode you
  are watching has arrived, Spritz downloads the opening minute of the one after it, so that one starts sooner.

**When the TV stops or goes away**
- **Spritz TV app: if the TV can't play the film** (for example *Format error*), the film comes back to the Mac
  and is paused there. The reason is on the TV. The note on the Mac mostly reads just *The TV stopped*. The Mac
  used to stay on *Playing on webOS TV*.
- **Spritz TV app:** if the TV is switched off or loses Wi-Fi, after about two minutes the film comes back to the
  Mac, paused, with *Lost contact with the TV*. If the TV comes back sooner, it carries on. This was tried by
  cutting the connection with a test program, not by switching the TV off.
- **Spritz TV app:** a film cancelled or finished while the TV was away no longer starts on it when it comes back.
- **With two Macs at home**, a TV goes back to its own Mac instead of staying with whichever answered first.
- **Spritz TV app: pressing Stop while the TV is away now sticks:** a TV that comes back is not sent the film again.
- **DLNA:** if the TV stops playing, or you press Home on it while it plays a file stored on your Mac (not a
  torrent), the film comes back to the Mac. The Mac used to stay on *casting* with a frozen clock.
- **Google Cast:** a torrent that stops downloading mid-film no longer looks like the film ended, so your place
  is kept and Up Next doesn't appear.
- **Spritz TV app, torrents: the TV now notices when the film ends**, so Up Next appears. It used to wait on the
  last second for good, on every torrent that played to its end.
- **DLNA:** Spritz no longer stops keeping track of the TV when one of its replies arrives cut off, and no longer
  shows a false *the TV rejected the file* after you've already moved on.
- **DLNA: a TV switched off and on while Spritz is open is listed once** in the cast menu. It used to get a new
  row each time, and only the newest worked.

**Torrents**
- **Opening the same torrent again carries on from what was already downloaded.** Closing it used to throw everything
  away. The last torrent's files stay until you open another one or quit Spritz. Two exceptions. When the disk has
  under about 10 GB free, the files go as soon as you close the torrent, as they always did. And nothing is kept for
  a torrent you opened by the web address of its `.torrent` file.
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
- **Pairing works again** when another program had taken the network port that TVs use to find Spritz, and has let
  go of it.
- **Subtitles cut short on a slow torrent** (Google Cast) are fetched again when you turn them back on.
- **SponsorBlock** no longer applies one video's skips to the next one.
- **For reports about the two Google Cast problems below**, Spritz can now write down what the connection did
  before the TV dropped it, and each place Continue Watching saves. Quit Spritz and start it from Terminal with
  `SPRITZ_DEBUG=1 /Applications/Spritz.app/Contents/MacOS/Spritz`. The log is `/tmp/spritz-cast.log`. It names the
  films you play, so read it before you send it to anyone.

### Known problems (more in the README)
**Found or confirmed while testing this release**
- **Picking a TV while a film is still opening can send it the wrong film.** A torrent or a web link takes a while
  to open. If another film was open before it and you pick the TV during that wait, the TV gets the earlier film,
  and the Mac's window carries the new film's name. This happened on the test TV with a torrent and the Spritz TV
  app. In tests with a stand-in for the TV, the same went for a web link, for Google Cast and DLNA, for AirPlay as
  long as the earlier film was still open, and for the next episode of a season pack. Pick the TV only once the new
  film plays on the Mac. If the wrong film has started, press Stop on the Mac and open the film again.
- **A film that is playing when you open a torrent goes on playing on the Mac** under the new film's name, until
  the torrent is ready. If that earlier film reaches its end during the wait, the place you had saved in the new
  one is lost. Shown in a test on the Mac with a stand-in for the player.
- **Spritz TV app: an episode you had begun before starts at 0:00** when you get to it during a film or at its end:
  by CH+ or CH−, from the Episodes list, by *Next episode* or by *Up next*. The place you had in it is overwritten.
  From the TV's home screen it is right: *Resume*, *Play* and the Episodes list there start where you were. Seen on
  the test TV with CH+. The other three ways showed it in tests with a stand-in for the TV, and so did the next
  episode on Google Cast and DLNA.
- **Spritz TV app: Stop on the TV, and Return to Mac, can miss the exact place** in a film that you opened on the
  Mac and that had a place saved further on. It happens when you send the film to the TV without pressing Resume,
  or press Resume and then skip back on the TV to before that place. What is kept can be up to five seconds old, or
  from before your last skip. After that, what you watch of it on the Mac is not saved until you skip on the Mac or
  pass the old place. Resume and Start over on the TV's home screen are not affected, as long as the Mac does not
  have the film open.
- **An audio language chosen during a cast to the TV** is forgotten, whether you pick it with the remote or in
  the Mac's menu. The next episode starts in the old language. So does the same film after Stop and a new start on
  the TV, or after Return to Mac. Subtitle choices are kept. To keep an audio language, pick it on the Mac before
  you send the film to the TV. The next-episode case was seen on the test TV; the other two in tests with a
  stand-in for the TV.
- **Spritz TV app: if Spritz on the Mac stops answering mid-film**, for example when it hangs, the TV ends up on
  *Can't play* with *Format error* about half a minute later. That wrongly blames the file. For the last ten seconds
  or so before it, the TV shows only a spinner and no reason. Nothing is wrong with the film: when the Mac answers
  again, the film is there, at the right place. A Mac that goes to sleep probably does the same; that was not
  tried. A silence of about 12 seconds does no harm.
- **Spritz TV app: holding Back on the remote** stops the film and then closes the TV app. Press it briefly. This
  was tried on the TV, with a script that repeats the key the way a held button does. Holding CH+ or CH− can play
  the next or previous episode without a second press; that was tried only in a test on the Mac. How the real
  remote repeats these keys is not known.
- **Spritz TV app: a skip right after the picture first shows**, within about half a second, may not be taken.
  Press again. It happened once in 16 tries.
- **While the Mac shows a torrent's list of files**, pressing *Resume* on the TV can be answered with *Your Mac is
  playing something else*. Choose a file on the Mac, or press Cancel there, and try again.
- **An MKV playing on the Spritz TV app does not move to AirPlay** when you choose AirPlay. Nothing happens and the
  film carries on where it is. Stop the cast, then choose AirPlay. Known from a test on the Mac; AirPlay was not
  tried on the TV.
- **Audio tracks that have neither a language nor a name** can show on the TV with a doubled number, such as
  *Audio 2 2*.

**Known before**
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
- **Spritz TV app, a torrent with nothing downloaded yet:** Resume needs about half a minute. *Get ready for
  Resume* helps only with a season pack opened from a magnet link. For that film, positions and subtitles can be a
  few seconds early if its start couldn't be found in time.
- **On Google Cast, AirPlay and DLNA, Up Next and *Still watching?* show on the Mac only.** On the Spritz TV app
  they show on both.
- **A torrent that stops downloading during a Google Cast cast** leaves the TV waiting with no message.
- **DLNA, torrents: pressing Home on the TV** leaves the Mac on *casting*. Press Stop on the Mac.
- **A subtitle file added while a film is on AirPlay** is not offered on the TV; subtitles inside the film are.
- Apple has not checked this app, so the first launch needs the steps under *Download*.
- YouTube: some of a video's formats may be missing. The downloader inside Spritz (`yt-dlp`) needs a helper
  program for them, and Spritz does not include it.
- **After Stop, the TV stays on its AirPlay screen** until you quit Spritz or leave AirPlay with the TV remote.
- When casting starts or AirPlay hands over, the TV can start a few seconds before where you were.
- **Spritz TV app: holding Left or Right on the TV remote** skips 30 seconds straight away, and adds the rest in a
  single jump when you release the key. On a busy TV one or two extra jumps can come in between.
- **A Mac on Wi-Fi and Ethernet at once** can hand a TV an address it cannot reach. Use one connection. This
  concerns Google Cast, DLNA and AirPlay. The Spritz TV app is sent the address it has already reached.
- **A season pack larger than your free disk space** can stop partway: episodes already watched stay on disk for
  as long as the torrent is open. Quitting Spritz frees the space.
- The TV app's hidden diagnostics screen (press 0 five times quickly) always shows *Dropped frames 0 of 0*. The LG
  does not report those counts.
- **Not yet verified:** the first-launch steps on a Mac that has never run Spritz; DLNA seeking in a torrent
  that many other people are downloading; a very large film that Spritz has to put into another file format for
  the TV, played straight after Spritz starts; a frozen picture over HDMI seen once during development; AirPlay
  failing once with the error *Cannot Decode* when started partway through a film; picture and sound staying
  aligned by eye over a whole film; rc.21 on the Mac with TV app 0.6.1, and rc.19 with TV app 0.7.0; installing TV
  app 0.7.0 over 0.6.1; the TV's screensaver while a film is paused; the TV leaving Spritz with Home or another
  input; a TV switched off or off Wi-Fi mid-film, and one that comes back within two minutes; and a Mac that goes
  to sleep mid-film.
- Receiver and casting were tested on one TV only. Other TVs and boxes that take Google Cast or AirPlay were not.

### Source and licences
GPL-3.0-or-later. The bundled ffmpeg is a GPL build, so the app conveys GPL and LGPL code. The source of those
components, at the exact versions inside this release, is attached here as
`Spritz-2.0.0-rc.21-corresponding-source.tar`: the upstream archives, the Homebrew build recipe for each
library, an index and checksums. Spritz's own source is this repository. The licence texts are inside the app
(in the **Help** menu, *Show Licenses in Finder*). See the README section *GPL binaries and corresponding source*.
