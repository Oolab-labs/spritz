## Spritz 2.0.0-rc.21 (test version)

Spritz plays films on your Mac and can send them to your TV. **Spritz Receiver** is an optional app for LG TVs.
**This is a test version, put out so that people can try it. One person tested it, on one Mac and one TV.**
Please read *What was tested* and *Known problems*.

**This release is about watching on a TV: picking up where you left off, knowing what's going on, and what happens
when the TV stops or goes away.** There was no rc.20 for the public; everything planned for it is here too, so
these notes cover everything since rc.19. It comes with a new TV app, **Spritz Receiver 0.7.0**. **Update both.** A
new Mac app with the old TV app, or the other way round, is expected to keep working, but nobody tried either pair
on the TV. Most of the new TV features need rc.21 on the Mac.

### Words used in these notes
- **rc.21** is the short name of this release. rc.19 was the one before it.
- **The Spritz TV app** is Spritz Receiver, the app for LG TVs that run webOS, LG's smart-TV system. **A Spritz
  TV** is a TV running that app.
- **Google Cast, DLNA and AirPlay** are three other ways a TV can take a film from a Mac. Many TVs have one or more
  of them built in. They do not need the Spritz TV app.
- **The TV menu** is the menu in Spritz on the Mac where you pick a screen to play on.
- **A season torrent** is one torrent that holds a whole season, or several seasons.
- **A magnet link** is a link that starts with `magnet:`. The other ways to open a torrent are a `.torrent` file,
  or the web address of one.
- **HDR** is video with a wider range of brightness and colour, and **SDR** is ordinary video. **4K** is a very
  detailed picture.

### Download
- **Mac app:** `Spritz-2.0.0-rc.21-arm64.dmg`, for Macs with an Apple chip (M1 or later) and **macOS 27 or later**.
  Open it and drag Spritz to Applications. The app does not carry a signature that Apple recognises, and Apple has
  not checked it, so macOS blocks it the first time you open it. To get past that, either open the Terminal app,
  paste `xattr -dr com.apple.quarantine /Applications/Spritz.app` and press Return, or try to open Spritz, then go
  to **Privacy & Security** in System Settings and click **Open Anyway**. Full steps:
  [Install, in the README](https://github.com/Oolab-labs/spritz#install). `Spritz-2.0.0-rc.21-arm64-mac.zip` is the
  same app as a zip file; most people want the `.dmg`.
- **TV app:** `com.spritz.receiver_0.7.0_all.ipk`. It is attached here, and the Mac app carries a copy: in the
  **Help** menu choose **Show Receiver Installer in Finder**. Putting it on a TV that has 0.6.1 should leave the TV
  paired with your Mac. It did with an earlier copy of the TV app that was never put out; it was not checked with
  0.7.0 straight over 0.6.1. **Devices** on the Mac marks a TV that still has 0.6.1, but only while Spritz Receiver
  is running on that TV.
- `Spritz-2.0.0-rc.21-corresponding-source.tar`: the code of the open-source parts inside the app whose licences
  say it has to be offered with the app (see *Source and licences*).
- `SHA256SUMS`: a list of fingerprints, for checking that a download arrived whole.

### What was tested
<!-- BEFORE PUBLISHING: do these things, then delete this comment.
     1. The app of this release, as people download it, was only installed and started on the Mac, where it
        found the TV. No check on the TV was run with it. Run the full check on that app with TV app 0.7.0, or
        at least the five checks of the afternoon of 23 December 2026, and bring this section up to date. If
        another app is published in its place, do the same with that one.
     2. For the seven changes made after the full check, these were not tried on the TV: Google Cast, DLNA and
        AirPlay; a film moved back from Google Cast or DLNA to the Spritz TV app; CH+ in a real season pack to
        an episode already begun; the Episodes list, Next episode and Up next to such an episode; Return to Mac
        and Replay with an older place further on; an audio language picked with the TV's remote; a web link
        or a pack's next episode still opening; the order of a season pack with a folder per season. The
        steadier download warning was not watched on a real download. When one has been tried, move it out of
        "Tried only in tests on the Mac" or "Not tried on the TV".
     3. The entries under Known problems that say "shown in tests with a stand-in for the TV" were not tried
        on the test TV. Among them: a Spritz TV picked after the film went to Google Cast, DLNA or AirPlay; a TV
        picked after "Only torrent over VPN" stopped the torrent; and a TV picked while "Resume from…" shows.
        If one is tried on the TV, say so in its entry.
     4. The four faults of the morning's check are fixed for the Spritz TV app only. If the published app goes
        further, change these:
        a. Google Cast, DLNA and AirPlay can still get the film before when picked while a film is opening.
           Remove the first entry under Known problems and the last sentence of "Picking another screen".
        b. A film that reached Google Cast, DLNA or AirPlay before the Mac's player had opened it: a Spritz TV
           picked then only waits. Remove the second entry under Known problems.
        c. An episode begun before still starts at 0:00 when the show moves on to it on Google Cast, DLNA or
           AirPlay. Remove that entry under Known problems.
        d. An audio language picked during a cast is kept only for films Spritz prepares for the TV (MKV and
           similar), only for a show, and not on the Mac after Return to Mac. Change the line under "Subtitles
           and audio" and the entry under Known problems.
        e. Google Cast, DLNA and AirPlay picked while "Resume from…" shows start where the Mac is, and the saved
           place is replaced. Change the line under "Picking up where you left off" and remove that entry under
           Known problems. -->
On one Mac and one LG TV (a 2024 model that runs webOS). The films were short clips made for the test. The torrents
were test torrents sent by a second program on the same Mac, not torrents from the internet.
- **The full check was of the app as it stood just before this release, together with TV app 0.7.0.** It was on the
  morning of 23 December 2026. That copy was an app made the same way as the one you download, and it was never put
  out. On the Spritz TV app: Resume; Stop and coming back later; the player with its panels; the language and the
  timing of subtitles; a change of audio; *Next episode* and *Up next*; a change of episode, in a season torrent
  and in a folder; a torrent that stalls; *Cancel*; Spritz frozen on the Mac; a broken connection between TV and
  Mac; the TV leaving Spritz for its browser; and Spritz quit in the middle of a film. A film was also moved, while
  playing, from the Spritz TV app to DLNA and back, and to Google Cast and back. One short 4K HDR10 clip was
  played. The TV labelled it 4K HDR10; no one looked at whether its colours were right. The full check was not run
  again after that.
- **This release is that copy plus seven changes on the Mac.** They are: a Spritz TV picked while a film is still
  opening; the place reached on a TV, saved even when an older place lies further on in the film; an episode
  already begun, reached from the TV; the audio language kept for the next episode; a Spritz TV picked while
  *Resume from…* shows; the order of season torrents; and the warning that a download is not keeping up. The first
  four fix faults that the full check found. The TV app did not change.
- **Five checks of those changes passed on the TV, with this release's code and TV app 0.7.0.** That was in the
  afternoon of the same day. Spritz was started on the Mac from the code it is made from, not as the app you
  download. All five were on the Spritz TV app. A TV picked while a torrent was still opening did not get the film
  that had been open before; it played the torrent's film once that had opened. Stop on the TV saved the TV's
  place, though an older place lay further on in the film, and what was then watched on the Mac was saved too. CH+
  to an episode left partway, in a folder, started it there and kept its place. An audio language picked on the Mac
  while the film played on the TV was there again in the next episode. A TV picked while *Resume from…* showed
  started at the saved place. The first four of these checks had failed on the earlier copy that morning.
- **The app as you download it** was installed on the Mac. It starts and it finds the TV. None of the checks on the
  TV was run with it.
- **How it was done.** No hand touched the remote or the Mac. A program sent the TV its key presses and worked the
  Mac, often by giving the app its orders directly instead of clicking. The connection was broken by a test program
  placed between TV and Mac; the TV was never switched off or taken off Wi-Fi. Leaving Spritz was done with a
  command meant for app makers, not with the remote. Nearly all of the morning's checks ran with Spritz writing
  down what it did, which it normally does not. Four of the faults found in the morning are fixed for the Spritz TV
  app in this release. What is left of them, and the other faults, are under *Known problems*.
- **Tried on that TV only with earlier copies of the app, not in the checks above:** the size and colours of
  subtitles, and the two *Get ready* settings. Those copies were never put out.
- **Tried only in tests on the Mac, with no TV:** wrong pairing codes, and a home with two Macs. Of the seven
  changes: a web link, or the next episode of a season torrent, still opening when a Spritz TV is picked; Return to
  Mac, Replay, Google Cast, DLNA and AirPlay with an older place saved further on; the Episodes list,
  *Next episode* and *Up next* to an episode already begun, and CH+ to such an episode in a season torrent; an
  audio language picked with the TV's remote; and the order of a season torrent with a folder for each season. The
  steadier download warning shows on the Mac; it was tried only in tests, not watched on a real download. All the
  tests on the Mac were run on this release's code: 3193 passed and 1 was skipped.
- **Not tried on the TV:** AirPlay, including a film moved to or from it; a film moved from Google Cast to DLNA or
  back; a second Spritz TV; the Magic Remote pointer; the screens for a TV that was removed, that the Mac does not
  know, or that finds the Mac with no room for it; an HDR film that Spritz had to change to SDR (*Shown in SDR*);
  the Home button on the remote; a TV really switched off or off Wi-Fi; a Mac asleep; and installing 0.7.0 over
  0.6.1. Since the seven changes, Google Cast and DLNA were not tried on the TV again, and no film was moved back
  from them to the Spritz TV app again.

### New on the TV (Spritz Receiver 0.7.0)
Marked *(Mac)* where the TV also needs rc.21 on the Mac. With an older Mac those either stay hidden or have no
effect.

**The home screen: pick up where you left off**
- **The film you stopped in** is there when the TV app opens, with the time left, **Resume** and **Start over**.
  *(Mac)*
- **Films and shows played on that TV before** are in a row below it: up to eight in all, the first one included.
  *Remove* takes one off the TV's list; its place stays on the Mac. To offer only the last film, turn off
  *Continue watching on the TV* in Settings. *(Mac)*
- **After an episode ends**, the home screen offers the next one in the folder or season torrent. An episode counts
  as finished once its credits start, so the TV does not offer you the credits. *(Mac)*
- If a film is no longer on the Mac, the TV says so instead of doing nothing. *(Mac)*
- **Stop on the TV** saves the exact place, also straight after a skip, and also in a film that had an older place
  saved further on. *(Mac)*
- A film resumed on the Mac and sent straight to the TV starts at the place you resumed from, not at 0:00. *(Mac)*

**A new player**
- **One bar with two to four icons.** Settings and subtitles are always there. Audio shows for a film with more
  than one audio choice, such as two languages. Episodes shows when there are several files to pick from. Each
  opens a panel on the right while the film keeps playing.
- **Episodes** lists the files of the season torrent, of the films you lined up, or of the folder; OK plays one,
  and the film keeps playing until it arrives. If you had begun that episode before, it starts where you left it.
  It starts from its beginning if you left it in its first 30 seconds or its last 20, or had reached its credits.
  *(Mac)*
- **Next episode** comes up when the credits start, on the TV and on the Mac. If Spritz can't find the credits, it
  comes up one minute before the end, or for something shorter than ten minutes in its last tenth. On the TV, an
  episode begun before starts where you left it here too, and so does one that *Up next* brings. *(Mac)*
- **CH+ / CH−** on the remote: the first press names the next or previous episode. Press again within 4 seconds and
  it plays, where you left it if you had begun it. *(Mac)*
- **Play and Play/Pause** on the remote also work on the *Up next* screen and, with rc.21 on the Mac, on
  *You stopped here*.

**Knowing what's going on**
- **The TV says what your Mac is doing** with what you asked for: *Opening on your Mac…*, why it said no, or why it
  failed. **Cancel** stops it. From the home screen you can cancel straight away. During a film, when you change
  episode, Cancel shows after 15 seconds; pressing it ends the film and brings up the home screen. *(Mac)*
- **One message at a time**, always in the same place, instead of up to three at once over the film.
- **A stalled torrent** shows the download speed and the number of sources. After a minute with nothing arriving it
  offers **Keep waiting** and **Stop**. *(Mac)*
- **The TV tells you when a film is HDR**, for a few seconds when it starts: *HDR10*, or *Shown in SDR* if Spritz
  changed it to SDR. *(Mac)* In the controls, a film of that size is labelled 4K, 1080p or 720p, and an HDR film is
  labelled HDR10, or as changed to SDR.
- **The TV shows your Mac's name**, and says which Mac isn't answering. *(Mac)*
- **When the TV leaves Spritz** and goes to another app, the Mac says so at once instead of showing a film still
  playing. If the TV closes Spritz, the film returns to the Mac. The note there mostly reads *The TV left Spritz*;
  once it read *The TV stopped*. This was tried with the TV's browser only. *(Mac)*
- **Faster start:** the home screen is readable at once. It used to appear after an animation of more than 2
  seconds. A remote press while the app starts acts instead of only skipping the animation.
- The TV's screensaver is now set to dim Spritz's controls, not the picture, while a film is paused. That is the
  setting LG's guide gives; what the TV then does was not looked at.

**Subtitles and audio**
- **Short lists of languages**, such as *English* or *Chinese (Simplified)*: Off and your languages first, then
  every other language from A to Z. Your languages are the TV's language and the last two you picked.
- **Size and colours** of the subtitles can be changed on the TV, with a sample to look at.
- **Timing from the remote:** Left or Right moves the subtitles 0.1 s at a time; Back undoes, OK keeps. For files
  on your Mac the change is remembered for the show's folder and shared with the Mac.
  *(the remembering and the sharing need the Mac)*
- **Your subtitle choice carries over to the next episode** of the same show, whether you made it on the Mac or on
  the TV. That goes for a language and for *Off*. **So does an audio language** picked while the film plays on the
  TV, with the remote or in the Mac's menu, for films that Spritz prepares for the TV (files ending in `.mkv` and
  similar). It does not for `.mp4` or `.mov` files that the TV plays as they are; see *Known problems*. An audio
  language chosen on the Mac before the film goes to the TV should be kept too; that was seen in a test on the Mac,
  not on the TV. *(Mac)*
- A subtitle or audio choice without a name gets a number, for example *Subtitle 4* or *Audio 1*.

**Connection screens**
- Instead of *Connecting…* forever, the TV names your Mac and says that it *removed this TV* or
  *doesn't know this TV*, with **Pair again** and **Change Mac**. During a film it shows a card instead, with **Not
  now** and **Pair again**, and the film keeps playing.
- *Spritz can't take another TV right now* when the Mac has no room for another TV. The TV connects by itself once
  a place frees. *(Mac)*
- *Update Spritz Receiver on this TV* is for a later Spritz on the Mac that this TV app can no longer talk to.
  Nothing in this release brings it up.
- *Update Spritz on your Mac* no longer offers **Pair again**, which would have thrown away a working pairing.

**Smaller things**
- One look for every screen: four text sizes, one kind of button, one kind of panel. The smallest text is larger.
- Long file names wrap instead of being cut off before the episode number.
- *Can't play* has a **Back** button and says what to do next.
- **Magic Remote:** pointing at a button highlights it; clicking the progress bar jumps there, and the time shows
  as you point.
- Pressing keys on the remote tells *Still watching?* that you are there. *(Mac)*

### New on the Mac since rc.19
**Picking up where you left off**
- **Resuming a torrent on the Spritz TV app now works late in a film.** It used to give up after a minute and
  nothing reached the TV.
- **On Google Cast, a torrent that you resume, or in which you jump to another point, starts at the right place**,
  not 10 to 25 seconds earlier, also when you jump again straight after a jump.
- **A film sent to a TV by DLNA starts where you were**, not at the beginning. This includes torrents: the TV can
  now also jump to another point in a torrent that is still downloading, so the TV's own progress bar works. If a
  TV has trouble with that, quit Spritz, open the Terminal app, paste this line and press Return:
  `SPRITZ_TORRENT_SEEK=0 /Applications/Spritz.app/Contents/MacOS/Spritz`. That starts Spritz with it turned off
  until you quit Spritz.
- **Google Cast: if the TV kept subtitles on from the last film you sent it**, the next film no longer restarts
  from the beginning.
- **Sending a second film to the same TV by DLNA within a few seconds** no longer jumps it to where the first film
  was.
- **The place you reach on a TV is saved, even when an older place lies further on in the film.** Such a film used
  to keep, after Stop on the TV or Return to Mac, a place up to five seconds old or from before your last skip.
  Nothing you then watched of it on the Mac was saved. Playing on a TV now counts as your answer to *Resume from…*:
  the new place is saved and the older one is replaced. Replay after a film has ended counts too. Stop on the TV
  was checked on the test TV with the Spritz TV app. Return to Mac, Replay, Google Cast, DLNA and AirPlay were
  checked only in tests on the Mac.
- **A Spritz TV picked while the Mac still shows *Resume from…* starts at the saved place**, and the Mac goes there
  too. The film used to start on the TV at its beginning, and the saved place was overwritten. Once the offer has
  gone, after about 8 seconds, the TV starts where the Mac is. With Google Cast, DLNA and AirPlay the film starts
  where the Mac is either way. In both of those cases the saved place is replaced a few seconds later. Press
  *Resume* first to keep it; see *Known problems*.
- **New setting, off by default: Get ready for Resume on the TV.** It acts in one case: the film at the front of
  the TV's home screen is one episode of a season torrent, you opened that torrent from a magnet link, and the Mac
  is not playing anything. Spritz then downloads the part around your place ahead of time, so Resume starts sooner.
  Single films and `.torrent` files get nothing from it. If you never press Resume, the download stops after ten
  minutes; until then it uses your connection and disk. On the test TV, Resume then played after 2 to 5 seconds,
  not after about half a minute. Those times are from earlier copies of the app that were never put out, not from
  this release.

**Starting a film on a TV**
- **Google Cast while the Spritz TV app is open:** the TV takes about 20 seconds to switch to its own Google Cast
  app. Spritz used to give up after 12 seconds, decide the TV was asleep and try again, and nothing played. It now
  waits.
- **Spritz TV app:** the Mac no longer shows a loading wheel over a film the TV is already playing.
- **A Spritz TV picked while a film is still opening waits for that film.** A torrent, a web link or the next
  episode of a season torrent takes a while to open. Picked in the Mac's TV menu during that wait, the TV used to
  play the film that had been open before, under the new film's name on the Mac. Now the Mac says *It will play on*
  your TV *as soon as it has opened*, and sends it then. Stop, or opening another film, calls that off. Two cases
  where the TV does not wait, or waits and gets nothing, are under *Known problems*.
- **Picking another screen while a film plays moves the film there:** from one Spritz TV to another, and between
  the Spritz TV app, Google Cast, DLNA and AirPlay. The first screen lets go. One exception, a `.mkv` file going
  from the Spritz TV app to AirPlay, is under *Known problems*. A different film that you open on the Mac does not
  go to the TV by itself: the TV stops and the Mac plays it. Pick the TV again to send it there. For Google Cast,
  DLNA and AirPlay, wait until the film plays on the Mac: picked sooner, they can get the film before; see
  *Known problems*.
- **The same show takes over:** a TV that asks for the film or show the Mac is playing gets it.
- **A film sent by Google Cast that never starts, or gives up,** comes back to the Mac where it was.
- **New setting, off by default: Get the next episode ready.** For season torrents. When the whole of the episode
  you are watching has arrived, Spritz downloads the opening minute of the one after it, so that one starts sooner.

**When the TV stops or goes away**
- **Spritz TV app: if the TV can't play the film** (for example *Format error*), the film comes back to the Mac and
  is paused there. The reason is on the TV. The note on the Mac mostly reads just *The TV stopped*. The Mac used to
  stay on *Playing on webOS TV*.
- **Spritz TV app:** if the TV is switched off or loses Wi-Fi, after about two minutes the film comes back to the
  Mac, paused, with *Lost contact with the TV*. If the TV comes back sooner, it carries on. This was tried by
  cutting the connection with a test program, not by switching the TV off.
- **Spritz TV app:** a film cancelled or finished while the TV was away no longer starts on it when it comes back.
- **With two Macs at home**, a TV goes back to its own Mac instead of staying with whichever answered first.
- **Spritz TV app: pressing Stop while the TV is away now sticks:** a TV that comes back is not sent the film
  again.
- **DLNA:** if the TV stops playing, or you press Home on it while it plays a file stored on your Mac (not a
  torrent), the film comes back to the Mac. The Mac used to stay on *casting* with a frozen clock.
- **Google Cast:** a torrent that stops downloading mid-film no longer looks like the film ended, so your place is
  kept and Up Next doesn't appear.
- **Spritz TV app, torrents: the TV now notices when the film ends**, so Up Next appears. It used to wait on the
  last second for good, on every torrent that played to its end.
- **DLNA:** Spritz no longer stops following the TV when one of its replies arrives cut off, and no longer shows a
  false *the TV rejected the file* after you've already moved on.
- **DLNA: a TV switched off and on while Spritz is open is listed once** in the Mac's TV menu. It used to get a new
  row each time, and only the newest worked.

**Torrents**
- **Opening the same torrent again carries on from what was already downloaded.** Closing it used to throw
  everything away. The last torrent's files stay until you open another one or quit Spritz. Two exceptions. When
  the disk has under about 10 GB free, the files go as soon as you close the torrent, as they always did. And
  nothing is kept for a torrent you opened by the web address of its `.torrent` file.
- **Season torrents with a folder for each season play in the right order.** Files are now put in order by folder,
  then by name. A torrent whose folders each hold `01.mkv`, `02.mkv` used to run 01, 01, 02, 02, so the first
  episode of season 2 came straight after the first of season 1. The order decides the file list, Next, *Up next*
  and, on the TV, CH+ and the Episodes list. Two files with the same name still look the same in the TV's Episodes
  list.
- **The warning that a download is not keeping up with the film is steady.** It is the line under a torrent film,
  such as *may stall in ~20s at this rate*. It now goes by the last half minute, so one burst or one gap no longer
  flips it. A film just opened is no longer measured against the length of the film before.
- **Somebody sharing a torrent could make Spritz run out of memory and close**, by claiming to have a part of the
  film that doesn't exist. Spritz now disconnects them.

**The window**
- **Messages show at the top of the window, on every screen.** Many couldn't be seen, on the home screen above all.
- **Settings and the list of files in a torrent fit the window**, down to the smallest size, and work with Tab,
  Return and Esc. The red, yellow and green buttons still work while one is open.
- **The AirPlay button** stays on its own row in the Mac's TV menu, and is never drawn on top of a pop-up window.

**Privacy**
- **Private torrents are only reported to the servers named inside them.** A torrent names servers where the people
  sharing it find each other. A `.torrent` file marked private used to be reported as well to public servers on a
  list that Spritz carries. That told them you had it, and could break a private site's rules. Now it is reported
  only to the servers named inside it. A magnet link carries no private mark, so open private torrents from their
  `.torrent` file.

**Smaller fixes**
- **Five wrong tries on a pairing code** no longer leave the TV showing a code that can't work; it shows a new one.
- **Pairing works again** when another program had been using the network channel that TVs use to find Spritz, and
  has let go of it.
- **Subtitles cut short on a slow torrent** (Google Cast) are fetched again when you turn them back on.
- **SponsorBlock**, which skips sponsor breaks in YouTube videos, no longer applies one video's skips to the next
  one.
- **A film that runs to its end while the next one is still opening** no longer wipes the place saved in the next
  one.
- **For reports about the two Google Cast problems below**, Spritz can now write down what the connection did
  before the TV dropped it, and each place Continue Watching saves. Quit Spritz, open the Terminal app, paste this
  line and press Return: `SPRITZ_DEBUG=1 /Applications/Spritz.app/Contents/MacOS/Spritz`. What it writes goes to
  the file `/tmp/spritz-cast.log`. It names the films you play, so read it before you send it to anyone.

### Known problems (more in the README)
**Found or confirmed while testing this release**
- **Google Cast, DLNA and AirPlay: picking the TV while a film is still opening can send it the wrong film.** A
  torrent, a web link or the next episode of a season torrent takes a while to open. If another film was open
  before it and you pick the TV during that wait, the TV gets the earlier film, and the Mac's window carries the
  new film's name. With AirPlay this happens only while the earlier film is still open. Shown in tests with a
  pretend TV; not tried on the test TV. Pick the TV only once the new film plays on the Mac. If the wrong film has
  started, press Stop on the Mac and open the film again. A Spritz TV waits for the new film instead.
- **A Spritz TV picked after a film has gone to Google Cast, DLNA or AirPlay** can get only the message
  *It will play on* your TV *as soon as it has opened*, and no film. The film stays on the other screen. If it
  stops playing there later and comes back to the Mac, it then goes to the Spritz TV by itself. This happens if the
  film reached the other screen before the Mac's own player had opened it. Press Stop on the Mac, open the film
  again, and pick the Spritz TV once it plays on the Mac. Shown in tests with a pretend TV; not tried on the test
  TV.
- **A film that is playing when you open a torrent goes on playing on the Mac** under the new film's name, until
  the torrent is ready. Shown in a test on the Mac with a pretend player. If the setting *Only torrent over VPN*
  stops the torrent, the new name stays over the old film until you open something else or press Stop. A TV picked
  in that state gets the old film, and a Spritz TV does not wait either. That too was shown only with a pretend TV.
- **Google Cast, DLNA and AirPlay: an episode you had begun before starts at 0:00** when the show moves on to it on
  that screen. The place you had in it is overwritten. The Spritz TV app now starts it where you left it. Shown for
  all three in tests with a pretend TV; not tried on the test TV.
- **Google Cast, DLNA and AirPlay: a TV picked while *Resume from…* shows starts where the Mac is**, not at the
  saved place, and a few seconds later the saved place is replaced. The same goes for a Spritz TV picked after the
  offer has gone. Press *Resume* on the Mac first, then pick the TV. Shown in tests with a pretend TV; not tried on
  the test TV.
- **Spritz TV app: *Up next* can count down into the middle of an episode** that you had begun before. The TV's
  home screen already did that. How long such an episode of a season torrent takes to start was not timed. Nothing
  of the next file is fetched ahead unless *Get the next episode ready* is on, and then only its first minute. So
  it may start more slowly than from its beginning.
- **Spritz TV app: an audio language picked while a film plays on the TV is not kept in every case.** It is kept
  for films that Spritz prepares for the TV (files ending in `.mkv` and similar), not for `.mp4` or `.mov` files
  that the TV plays as they are. It is kept for a show, which is a folder on your Mac or a season torrent, not for
  a single film from a torrent or a web link. For files on your Mac that means every film in the same folder gets
  the language. An audio choice that has no language set in the file is not kept. A pick made a few seconds before
  the next episode starts can be lost. After Return to Mac, the Mac carries on in the language it had before. On
  the test TV, only the next episode in a folder was tried.
- **Spritz TV app: if Spritz on the Mac stops answering mid-film**, for example when it hangs, the TV ends up on
  *Can't play* with *Format error* about half a minute later. That wrongly blames the file. For the last ten
  seconds or so before it, the TV shows only a loading wheel and no reason. Nothing is wrong with the film: when
  the Mac answers again, the film is there, at the right place. A Mac that goes to sleep probably does the same;
  that was not tried. A silence of about 12 seconds does no harm.
- **Spritz TV app: holding Back on the remote** stops the film and then closes the TV app. Press it briefly. This
  was tried on the TV, with a program that repeats the key the way a held button does. Holding CH+ or CH− can play
  the next or previous episode without a second press; that was tried only in a test on the Mac. How the real
  remote repeats these keys is not known.
- **Spritz TV app: a skip right after the picture first shows**, within about half a second, may not be taken.
  Press again. It happened once in 16 tries.
- **While the Mac shows a torrent's list of files**, pressing *Resume* on the TV can be answered with
  *Your Mac is playing something else*. Choose a file on the Mac, or press Cancel there, and try again.
- **A `.mkv` file playing on the Spritz TV app does not move to AirPlay** when you choose AirPlay. Nothing happens
  and the film carries on where it is. Stop playing on the TV first, then choose AirPlay. Known from a test on the
  Mac; AirPlay was not tried on the TV.
- **Audio choices that have neither a language nor a name** can show on the TV with a doubled number, such as
  *Audio 2 2*.

**Known before**
- **Google Cast:** the LG sometimes closes Spritz's Google Cast connection mid-film. Spritz reconnects, which can
  restart the picture once or twice at the same spot, and on a bad run it can repeat. Not understood yet.
- **Google Cast:** Continue Watching has sometimes saved the wrong place, or none, for a film sent to the TV. It
  could not be made to happen on purpose.
- **Google Cast while the Spritz TV app is open** takes about 20 seconds to start (the TV switching apps).
- **Subtitle timing set on the TV is not remembered for torrents**, only for files on your Mac.
- **A magnet link for a private torrent** is still reported to the public servers on Spritz's list before its
  details arrive. Use the `.torrent` file.
- **AirPlay, resuming a torrent partway through:** the TV waits while Spritz prepares the film from the beginning
  up to your place (about a minute at 5 MB/s), and it can then start about 25 seconds early. Files on your Mac are
  not affected.
- **Spritz TV app, a torrent with nothing downloaded yet:** Resume needs about half a minute.
  *Get ready for Resume* helps only with a season torrent opened from a magnet link. For that film, positions and
  subtitles can be a few seconds early if its start couldn't be found in time.
- **On Google Cast, AirPlay and DLNA, Up Next and *Still watching?* show on the Mac only.** On the Spritz TV app
  they show on both.
- **A torrent that stops downloading while it plays by Google Cast** leaves the TV waiting with no message.
- **DLNA, torrents: pressing Home on the TV** leaves the Mac on *casting*. Press Stop on the Mac.
- **A subtitle file added while a film is on AirPlay** is not offered on the TV; subtitles inside the film are.
- Apple has not checked this app, so the first time you open it needs the steps under *Download*.
- YouTube: some of the picture qualities and file types that YouTube offers for a video may be missing. The part of
  Spritz that fetches web videos (`yt-dlp`) needs a helper program for them, and Spritz does not include it.
- **After Stop, the TV stays on its AirPlay screen** until you quit Spritz or leave AirPlay with the TV remote.
- When a film starts on a TV, or AirPlay takes over, the TV can start a few seconds before where you were.
- **Spritz TV app: holding Left or Right on the TV remote** skips 30 seconds straight away, and adds the rest in a
  single jump when you release the key. On a busy TV one or two extra jumps can come in between.
- **A Mac on Wi-Fi and a network cable at once** can hand a TV an address it cannot reach. Use one connection. This
  concerns Google Cast, DLNA and AirPlay. The Spritz TV app is sent the address it has already reached.
- **A season torrent larger than your free disk space** can stop partway: episodes already watched stay on disk for
  as long as the torrent is open. Quitting Spritz frees the space.
- The TV app's hidden screen of technical readings (press 0 five times quickly) always shows
  *Dropped frames 0 of 0*. The LG does not report those counts.
- **Not yet checked:** the first-time steps on a Mac that has never run Spritz; jumping to another point, by DLNA,
  in a torrent that many other people are downloading; a very large film that Spritz has to repack into another
  kind of file for the TV, played straight after Spritz starts; a frozen picture over HDMI, seen once while Spritz
  was being made; AirPlay failing once with the error *Cannot Decode* when started partway through a film; picture
  and sound staying together, judged by eye, over a whole film; rc.21 on the Mac with TV app 0.6.1, and rc.19 with
  TV app 0.7.0; installing TV app 0.7.0 over 0.6.1; the TV's screensaver while a film is paused; the TV leaving
  Spritz with Home or another input; a TV switched off or off Wi-Fi mid-film, and one that comes back within two
  minutes; and a Mac that goes to sleep mid-film.
- The Spritz TV app and playing on a TV were tested on one TV only. Other TVs and boxes that take Google Cast or
  AirPlay were not.

### Source and licences
Spritz is open-source software under the GNU General Public License, version 3 or later (`GPL-3.0-or-later`). The
copy of ffmpeg inside the app is one made under the GNU General Public License, so the app carries parts under that
kind of licence and under the GNU Lesser General Public License. Those licences say that the code of such parts has
to be offered together with the app. That code, at the exact versions inside this release, is attached here as
`Spritz-2.0.0-rc.21-corresponding-source.tar`: each part's code as its makers put it out, the instructions each
part was put together with, a list of what is there, and fingerprints. Spritz's own code is this GitHub project.
The licence texts are inside the app (in the **Help** menu, *Show Licenses in Finder*). See the README section
*GPL binaries and corresponding source*.

