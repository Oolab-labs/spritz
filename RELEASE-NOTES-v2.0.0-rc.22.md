## Spritz 2.0.0-rc.22 (test version)

Spritz plays films on your Mac and can send them to your TV. **Spritz Receiver** is an optional app for LG TVs.
**This release fixes faults. It adds nothing new.** One of them concerns the safety of a paired TV, so **if you use
Spritz Receiver, install the new TV app, 0.8.0, as well as the new Mac app.**

<!-- BEFORE PUBLISHING: do the checks under "What was tested" on a TV, write down what happened, and remove this comment. -->

### Download
- **Mac app:** `Spritz-2.0.0-rc.22-arm64.dmg`, for Macs with an Apple chip (M1 or later) and **macOS 27 or later**.
  Open it and drag Spritz to Applications. Apple has not checked this app, so macOS blocks it the first time you open
  it. To allow it, try to open Spritz, then go to **System Settings → Privacy & Security** and click **Open Anyway**.
  Or paste `xattr -dr com.apple.quarantine /Applications/Spritz.app` into Terminal and press Return. Full steps:
  [Install, in the README](https://github.com/Oolab-labs/spritz#install).
- **TV app, for LG TVs:** `com.spritz.receiver_0.8.0_all.ipk`. The Mac app carries a copy: **Help → Show Receiver
  Installer in Finder**. Update the Mac first, then install the TV app over the old one; the TV should stay paired.
  **Devices** on the Mac marks a TV that still has an older one, while Spritz Receiver is open on it.
  [How to install it](https://github.com/Oolab-labs/spritz/blob/main/docs/lg-tv-app.md).
- `Spritz-2.0.0-rc.22-arm64-mac.zip` is the same Mac app as a zip file. The `corresponding-source` tar is the code of
  the open-source parts inside the app, and `SHA256SUMS` is for checking that a download arrived whole.

### Safety fixes
- **A device on your home network could take over a paired TV** running Spritz Receiver, without anyone touching the
  remote. The notes for rc.18 said this was closed; it was not, in every case. A paired TV no longer pairs again unless
  you choose **Pair again** on it. *(TV app 0.8.0)*
- **A TV could obey commands on a connection it had already given up.** It now listens only to the one in use.
  *(TV app 0.8.0)*
- **A film's own language label could change where Spritz wrote its temporary files.** Such a film had to be made for
  the purpose. The label is now cleaned before it is used. *(Mac)*

### Fixed on the Mac
- **Films with `%` in their name can be sent to a TV**, such as *100% Wolf.mkv*.
- **Google Cast can be used for a 4K film on your Mac when DLNA did not work.** If a TV offers both, a 4K film still goes
  over DLNA first, because that keeps the original picture. Pick **Google Cast** again and Spritz now uses it. Before, it
  went over DLNA every time.
- **A film paused on Google Cast stays paused.** After about half a minute it used to start again by itself. Moving
  the seek bar, or changing the audio or subtitles, while it is paused no longer starts it either.
- **The arrow keys skip from where the TV is**, not from where you started casting. They could send the TV back to the
  beginning.
- **Opening another film while casting** plays it normally. It used to play under a note saying the TV had stopped, and
  could not be paused.
- **Replay works after a film has ended** on the Mac, Google Cast or DLNA. It did nothing. After Google Cast or DLNA, it
  plays on the Mac.
- **Subtitle files saved as UTF-16** are changed to UTF-8, which TVs read, before they are sent to a TV. They came out
  garbled or empty.
- **Sound stays in step when a torrent film starts partway through on Spritz Receiver.** If the film's sound was Dolby
  or DTS, it played about half a second early after *Resume*, a long skip or a change of audio language, until the film
  was loaded again.
- **Sound stays in step on Google Cast too.** A film started anywhere but the beginning played its sound about half
  a second early when that sound was DTS or another kind the TV is not sent as it is.
- **A subtitle file you add shows the right lines on Google Cast.** After *Resume* or a skip it showed lines from
  the wrong part of the film. The *earlier* and *later* items for subtitle timing now work from the start of a film;
  they did nothing in its first hour.
- **The TV app notices when your Mac has gone.** If the Mac slept or dropped off the network mid-film, the TV said
  "Can't play" and "Playback error" once the picture ran out, as if the film were bad. It now says within about
  15 seconds that the Mac has disconnected, and then that Spritz stopped. *(TV app 0.8.0, with the new Mac app)*
- **The Mac says what is happening while a film is on its way to Spritz Receiver.** It said nothing while the film was
  prepared, then "Playing on" before the TV had played anything. It now says "Getting … ready", then "Starting on",
  and "Playing on" only once the TV has the film.
- **Some torrents found nobody to download from.** Two causes are fixed: the list of other people that some torrents'
  servers send was misread, and on a network that prefers IPv6 the search for people never got started.

### What was tested
- **In automatic tests**, with pretend TVs: every fix above.
- **On a real TV** (an LG 55NANO80T6A, TV app 0.8.0): the TV app was installed over 0.7.0, stayed paired and played a
  film. The sound fixes, on Spritz Receiver and on Google Cast, were checked with a film that flashes and beeps at the
  same moment, and the subtitle fix on Google Cast with lines made to appear at the flashes. On Google Cast a paused
  film stayed paused for a minute, moving the seek bar while paused kept it paused, and a film with `%` in its name
  played. **One check failed:** moving the seek bar and pressing an arrow key a third of a second later ended the
  cast. **Not tried yet:** a 4K film, UTF-16 subtitles, Replay, and DLNA.
- To check before this goes out, with the app as people will download it:
  1. Install TV app 0.8.0 over 0.7.0. The TV stays paired and plays a film. **Pair again** still works.
  2. Google Cast: pause for a minute, move the seek bar, then press Play on the Mac. Pause again, and press Play on the
     TV's remote.
  3. Move the seek bar while casting, then press an arrow key straight away.
  4. A 4K film on a TV with both Google Cast and DLNA: pick Google Cast, let DLNA start, pick Google Cast again.
  5. A film with `%` in its name, and one with a UTF-16 subtitle file, over Google Cast and over DLNA.
  6. Replay after a film ends on the Mac and after one ends on the TV.

### Known problems
The faults known in rc.21 that are not listed above are still there. The ones to know about:
- **Pick a TV only once the new film plays on the Mac.** With Google Cast, DLNA and AirPlay, the TV can otherwise get the
  film that was open before.
- **When *Resume from…* shows, press Resume before you pick a TV**, or your saved place can be replaced.
- **An episode you had already begun starts from the beginning** when a series moves on to it on Google Cast, DLNA or
  AirPlay, and your place in it is lost.
- **AirPlay is 1080p without HDR.** Use DLNA for 4K and HDR.

[The full list](https://github.com/Oolab-labs/spritz/blob/main/docs/known-problems.md) has the rest.

### Source and licences
Spritz is open-source software under the GNU General Public License, version 3 or later (`GPL-3.0-or-later`). The code of
the GPL and LGPL parts inside the app, at the exact versions in this release, is attached as
`Spritz-2.0.0-rc.22-corresponding-source.tar`. The licence texts are in the app: **Help → Show Licenses in Finder**. See
[*GPL binaries and corresponding source*](https://github.com/Oolab-labs/spritz/blob/main/docs/releasing.md#gpl-binaries-and-corresponding-source).
