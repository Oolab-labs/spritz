## Spritz 2.0.0-rc.22 (test version)

Spritz plays films on your Mac and can send them to your TV. **Spritz Receiver** is an optional app for LG TVs.
**This release fixes faults. It adds nothing new.** One of them concerns the safety of a paired TV, so **if you use
Spritz Receiver, install the new TV app, 0.8.0, as well as the new Mac app.**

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
- **Windows (beta):** `Spritz-2.0.0-rc.22-windows-x64-setup.exe`, for PCs with 64-bit Windows 10 or 11. This is the
  first Windows version offered for testing. Read **Windows beta**, below, before you install it.
- `Spritz-2.0.0-rc.22-arm64-mac.zip` is the same Mac app as a zip file. The `corresponding-source` tar is the code of
  the open-source parts inside the Mac app, `windows-corresponding-source` the same for the Windows one, and `SHA256SUMS` is for checking that a download arrived whole.

### Windows beta
This is the first Windows version anyone outside the project can try. Please treat it as a test: it has run on very
few PCs.
- **Installing.** If your browser says the file isn't commonly downloaded, choose **Keep**. Windows then stops the
  installer with a blue window, "Windows protected your PC", because the installer is not signed. Click **More info**,
  then **Run anyway**. Spritz installs for your Windows account only, without an administrator password, and opens.
- **The first time it opens,** Windows Firewall asks whether Spritz may use your network. Allow it on **private
  networks**, or your TV cannot fetch the film from your PC.
- **What it does:** plays files, links and torrents, and sends them to a TV over Google Cast, DLNA and Spritz Receiver.
- **What is missing:** AirPlay, the keyboard's media keys, and fast conversion. When a film has to be converted for a
  TV, a PC does it more slowly than a Mac.
- **What has been tried:** a test machine installs it, plays a film, installs it over an older copy and removes it,
  on every change. One real PC (Windows 10) ran earlier builds: playing, and casting over DLNA and Google Cast.
- **What nobody has tried:** this exact installer on a real PC; Windows 11; NVIDIA or AMD graphics; an HDR screen;
  Spritz Receiver from a PC; a full-length film sent to a TV.
- **Known problem:** Spritz can stay running after its window is closed. If an update or an uninstall says Spritz is
  still running, end it in Task Manager and try again.
- **To update,** run the newest installer over the old copy. **To remove it,** open **Settings → Apps**, find Spritz and
  choose **Uninstall**.
- **Tell us what happens,** good or bad: [open an issue](https://github.com/Oolab-labs/spritz/issues/new/choose) and
  pick "Windows test report". [More about the Windows version](https://github.com/Oolab-labs/spritz/blob/main/docs/windows.md).

### Safety fixes
- **A device on your home network could take over a paired TV** running Spritz Receiver, without anyone touching the
  remote. The notes for rc.18 said this was closed; it was not, in every case. A paired TV no longer pairs again unless
  you choose **Pair again** on it. *(TV app 0.8.0)*
- **A TV could obey commands on a connection it had already given up.** It now listens only to the one in use.
  *(TV app 0.8.0)*
- **A film's own language label could change where Spritz wrote its temporary files.** Such a film had to be made for
  the purpose. The label is now cleaned before it is used. *(Mac)*
- **A part that Spritz uses for torrents was updated**, after faults were found in it that could make Spritz stop
  working until it was opened again. *(Mac)*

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
- **The TV app notices when your Mac has gone, and waits for it.** If the Mac slept or dropped off the network
  mid-film, the TV said "Can't play" and "Playback error" once the picture ran out, as if the film were bad. It now says
  within about 15 seconds that the Mac has disconnected. When the picture runs out, it says the Mac isn't answering and
  waits. When the Mac is back, the film carries on from where the picture stopped. *(TV app 0.8.0, with the new Mac app)*
- **The Mac notices when a TV running Spritz Receiver has gone.** It went on saying "Playing on" for half a minute or
  more after the TV was switched off. It now says within about 15 seconds that the TV is not answering.
- **The Mac says what is happening while a film is on its way to Spritz Receiver.** It said nothing while the film was
  prepared, then "Playing on" before the TV had played anything. It now says "Getting … ready", then "Starting on",
  and "Playing on" only once the TV has the film.
- **Google Cast gets going again when it sticks.** A TV could stay on "buffering" after a film was sent to it. Spritz
  now notices, asks the TV to carry on, and sends the film again if that does not help.
- **When a film never starts on a DLNA TV, Spritz says so** and suggests another way of casting, such as Google Cast.
- **Spritz Receiver's home screen shows its list straight away.** It waited for a picture of the first film. Making
  those pictures no longer gets in the way of a film that is playing.
- **Some torrents found nobody to download from.** Two causes are fixed: the list of other people that some torrents'
  servers send was misread, and on a network that prefers IPv6 the search for people never got started.

### What was tested
- **In automatic tests**, with pretend TVs: every fix above.
- **On a real TV** (an LG 55NANO80T6A, TV app 0.8.0), with the packaged Mac app:
  - The TV app was installed over 0.7.0, stayed paired and played a film. After **Forget** on the Mac, the TV offered
    **Pair again**; a new code paired it and a film played.
  - The sound fixes, on Spritz Receiver and on Google Cast, with a film that flashes and beeps at the same moment; the
    subtitle fix on Google Cast, with lines made to appear at the flashes.
  - Google Cast: a paused film stayed paused, for 90 seconds in four runs; moving the seek bar while paused kept it
    paused; Play on the Mac started it. Play on the TV's remote started it in five tries, four of them from the right
    place (see Known problems for the fifth).
  - Google Cast: moving the seek bar and pressing an arrow key straight afterwards carried on from the right place, six
    times out of six. It had failed once on 30 December.
  - A 4K film on a TV with both Google Cast and DLNA: picked for Google Cast, it went over DLNA; picked again, it played
    over Google Cast.
  - A film with `%` in its name, over Google Cast and over DLNA.
  - A UTF-16 subtitle file: over DLNA and over Google Cast the TV was handed readable text.
  - Replay after a film ended on the Mac, on Google Cast and on DLNA.
  - Spritz Receiver with the Mac frozen for 50 seconds mid-film: the TV said the Mac had disconnected, waited, and
    carried on from where the picture stopped once the Mac was back.
  - These were run on the packaged app before the torrent part was updated. The final build, the one you download, was
    checked again for: a film on Spritz Receiver, a torrent film, Google Cast, DLNA, and the Mac frozen mid-film.
  - Spritz Receiver with the TV cut off from the Mac mid-film, as when it is switched off: the Mac said within about
    16 seconds that the TV was not answering.
- **Not tried on a real TV:** a film that never starts over DLNA; the home screen's list.

### Known problems
The faults known in rc.21 that are not listed above are still there. The ones to know about:
- **Pick a TV only once the new film plays on the Mac.** With Google Cast, DLNA and AirPlay, the TV can otherwise get the
  film that was open before.
- **When *Resume from…* shows, press Resume before you pick a TV**, or your saved place can be replaced.
- **An episode you had already begun starts from the beginning** when a series moves on to it on Google Cast, DLNA or
  AirPlay, and your place in it is lost.
- **After a pause on Google Cast, Play on the TV's remote can go wrong.** Once in five tries the film waited about
  45 seconds before carrying on, and Spritz then showed a place about a minute too far on.
- **AirPlay is 1080p without HDR.** Use DLNA for 4K and HDR.
- **Spritz Receiver changes Dolby sound to AAC.** A film's Dolby 5.1 sound reaches the TV as AAC 5.1. DLNA sends it as
  it is.

[The full list](https://github.com/Oolab-labs/spritz/blob/main/docs/known-problems.md) has the rest.

### Source and licences
Spritz is open-source software under the GNU General Public License, version 3 or later (`GPL-3.0-or-later`). The code of
the GPL and LGPL parts inside the app, at the exact versions in this release, is attached as
`Spritz-2.0.0-rc.22-corresponding-source.tar`, and for the Windows version as
`Spritz-2.0.0-rc.22-windows-corresponding-source.tar`. The licence texts are in the app: **Help → Show Licenses in Finder**. See
[*GPL binaries and corresponding source*](https://github.com/Oolab-labs/spritz/blob/main/docs/releasing.md#gpl-binaries-and-corresponding-source).
