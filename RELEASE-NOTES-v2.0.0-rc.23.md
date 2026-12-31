## Spritz 2.0.0-rc.23 (test version) — DRAFT, not published

Spritz plays films on your Mac and can send them to your TV. **Spritz Receiver** is an optional app for LG TVs.
**This release is mostly about the TV app, 0.9.0: its home screen and the screens around a film have a new look.**
It needs the new Mac app too. *These notes are a draft: the list below is what is in the build so far, and more TV
work is still to come before this is released.*

### Download
- **Mac app:** `Spritz-2.0.0-rc.23-arm64.dmg`, for Macs with an Apple chip (M1 or later) and **macOS 27 or later**.
  Open it and drag Spritz to Applications. Apple has not checked this app, so macOS blocks it the first time you open
  it. To allow it, try to open Spritz, then go to **System Settings → Privacy & Security** and click **Open Anyway**.
  Or paste `xattr -dr com.apple.quarantine /Applications/Spritz.app` into Terminal and press Return. Full steps:
  [Install, in the README](https://github.com/Oolab-labs/spritz#install).
- **TV app, for LG TVs:** `com.spritz.receiver_0.9.0_all.ipk`. The Mac app carries a copy: **Help → Show Receiver
  Installer in Finder**. Update the Mac first, then install the TV app over the old one; the TV should stay paired.
  **Devices** on the Mac marks a TV that still has an older one, while Spritz Receiver is open on it.
  [How to install it](https://github.com/Oolab-labs/spritz/blob/main/docs/lg-tv-app.md).
- **Windows (beta):** `Spritz-2.0.0-rc.23-windows-x64-setup.exe`, for PCs with 64-bit Windows 10 or 11. This is the
  first Windows version offered for testing. Read **Windows beta**, below, before you install it.
- `Spritz-2.0.0-rc.23-arm64-mac.zip` is the same Mac app as a zip file. The `corresponding-source` tar is the code of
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

### New on the TV (TV app 0.9.0, with the new Mac app)
- **The home screen shows the frame where you stopped**, full screen, behind the film's name and its buttons. It
  changes as you move along the row of films. A switch in the Mac's Settings, under "Continue watching on the TV",
  turns the picture off. The picture is made on your Mac and never leaves your home network.
- **Up next** now stands where the home screen's words stand, over the film's last frame. The seconds are in the line
  above the name and run along the Play now button. "Cancel" is now "Not now".
- **When a film can't be played, the TV says what happened in plain words**: "This TV can't play it" for a film that
  never starts, "The film stopped" with the time for one that breaks part of the way in. The error number is gone
  from the screen.
- **Try again** on that screen asks the Mac for the same film again, from where it stopped.
- **Settings from the home screen**: the three dots in the top corner open Settings (subtitle size and colours) and
  Info (what this TV can play, and both apps' versions). The hidden panel behind pressing 0 five times is gone.

### Fixed
- Over Google Cast and with Spritz Receiver, sound and picture stay together after resuming part of the way in.
- A film's picture for the TV's home screen is made gently, and never while a film is being sent to a TV.

### What was tested
On an LG 55NANO80T6A with test builds: the home picture, Up next, "can't play", Try again and Settings from home,
with the remote's keys. **Not yet tested:** the Magic Remote pointer on the new screens, an HDR film's home picture,
and the picture giving way to the film when it starts.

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
`Spritz-2.0.0-rc.23-corresponding-source.tar`, and for the Windows version as
`Spritz-2.0.0-rc.23-windows-corresponding-source.tar`. The licence texts are in the app: **Help → Show Licenses in Finder**. See
[*GPL binaries and corresponding source*](https://github.com/Oolab-labs/spritz/blob/main/docs/releasing.md#gpl-binaries-and-corresponding-source).
