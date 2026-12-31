# Spritz Receiver, the TV app for LG webOS

Spritz Receiver is a small web app that runs on an LG webOS TV and plays what your Mac sends it. It is separate from the Mac app and is **optional**: DLNA, Chromecast and AirPlay need nothing installed on the TV. It exists for what those routes can't do well, such as switching audio language and picking subtitles from the TV remote.

## Before you start

The TV app is not in LG's store. You install it as a developer app, which takes a free LG developer account and a while.

**It does not stay forever.** LG allows apps like this for a limited time, at most 1000 hours (about six weeks) according to
[LG's documentation](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app). When the time is up, the TV removes the
app. To keep it, open LG's *Developer Mode* app on the TV before then and extend the time. If you miss it, install the app again.

## Install it

Install Spritz on your Mac first.

1. **On the TV**, turn on Developer Mode: install LG's *Developer Mode* app from the store, sign in with a free LG developer account,
   switch **Dev Mode Status** on and let the TV restart. Then switch **Key Server** on, and note the TV's IP address and the passphrase
   the app shows.
2. **On the Mac, get the TV app:** in Spritz choose **Help → Show Receiver Installer in Finder**. The file ends in `.ipk`, the kind LG TVs
   install. It is also attached to each [release](https://github.com/Oolab-labs/spritz/releases).
3. **On the Mac, get the program that puts it on the TV:** download
   [dev-manager-desktop](https://github.com/webosbrew/dev-manager-desktop/releases). Add your TV in it with the IP address and passphrase
   from step 1, and install the `.ipk` file.

If you would rather use LG's command-line tools (`npm i -g @webos-tools/cli`) for step 3: register the TV once with `ares-setup-device`,
fetch its key with `ares-novacom --device <name> --getkey` (it asks for the passphrase), then run
`ares-install --device <name> com.spritz.receiver_<version>_all.ipk`.

## Pair it with your Mac

1. Open Spritz on your Mac.
2. Open Spritz Receiver on the TV and wait, up to about a minute, for a **4-digit code**.
3. Type the code on the Mac, in the box that appears on the home screen (*… wants to pair*) or at the bottom of the cast menu.

You do this once per TV. The code changes every five minutes. Five wrong tries use a code up, and the TV shows a new one; after that has
happened twice, choose **Get a new code** on the TV.

To disconnect a TV, press **Forget** beside it under **Devices** on the Mac. The TV then says that your Mac *removed this TV* and offers
**Pair again**, which gets a new code, and **Change Mac**, which looks for a different Mac. If a film is playing, it carries on.

## Updating

Update Spritz on the Mac first. Then install the TV app that comes with it over the old one, the same way as the first time. You
should not have to pair again. **Devices** on the Mac says when a TV has an older version, but only while Spritz Receiver is open on that TV;
Spritz does not update the TV for you.

**Updating the receiver over an installed copy keeps its pairing** (checked going from 0.5.0 to 0.6.0; not checked going from 0.6.1 to 0.7.0, or from 0.7.0 to 0.8.0). **Removing and reinstalling it, or a lapsed Developer Mode session, can change the TV's identity**, so you may have to pair again, and the Mac then lists the old entry as an offline duplicate (it shows when it was last seen). **Forget** the stale one. Developer Mode apps are removed when a session lapses, so expect this.

## If the TV can't find your Mac

Check that Spritz is open on the Mac, and that both are on the same network, not a guest one. Wait about a minute. If the TV then asks for
the Mac's address, type the one on Spritz's home screen on the Mac, after *If your TV can't find this Mac, type this address on the TV*.

In detail: the TV tries the Mac it knew last, then searches its own network. Only if it can't learn its own address does it try common home ranges instead (`192.168.1.x`, `192.168.0.x`, `10.0.0.x`, `10.0.1.x`). A TV on a guest network or a separate VLAN won't find the Mac. Put both on the same network. The search can take about a minute. If it finds nothing, a TV that has never met a Mac shows **Can't find Spritz** with a box for the Mac's address; a TV that knows your Mac says that it *isn't answering*, keeps looking, and offers **Type an address** for the same box.

## Where it has been tested

On one TV, an LG 55NANO80T6A with webOS 24. Other models and versions are untested. The history:

Receiver 0.3.2 was exercised on it (webOS firmware 33.31.61) for the search, typed-address, pairing, code-refresh and pair-again flows, and for playing a local file and a streaming torrent with audio and subtitles switched from both the Mac and the TV's own menu. Receiver 0.4.0 was checked on the same TV on webOS 24 (firmware 33.31.75): pairing from the Mac's code field, the start and end times on screen, the launcher icon and launch screen, and a cast started at a position that used to freeze. Receiver 0.5.0 was checked on the same TV with a torrent MP4 carrying two embedded subtitle tracks: both appeared in the TV's menu and showed the right lines after seeking. Receiver 0.6.0 was checked on the same TV with the packaged rc.18: installed over 0.5.0 it kept the pairing, refused rc.17 with *Update Spritz on your Mac*, reconnected to rc.18 without a code, and after **Forget** paired again through *Get a new code*. This was driven over the TV's web inspector and the Mac, not by a person holding the remote. Receiver 0.6.1 was checked with the packaged rc.19 and again with an unreleased rc.20 build: start, resume, switching audio and subtitles, resuming a torrent, and Stop; switching the TV off mid-film was checked on a development build. Receiver 0.7.0 was checked with rc.21; what was and wasn't tried is in the [release notes](https://github.com/Oolab-labs/spritz/releases/tag/v2.0.0-rc.21). Other models and webOS versions are untested. Receiver and Mac app versions are meant to be used together: **Devices** shows the receiver's version and flags a TV running an older one, but the Mac app does not update it for you.

## Version history

**The TV checks the Mac too (receiver 0.6.0 and later).** Each time they connect, the Mac has to prove it holds the same pairing as the TV, and until it does the TV ignores its commands and reports nothing. A Mac older than Spritz 2.0.0-rc.18 can't do this, so a 0.6.0 TV refuses it with *Update Spritz on your Mac*. **Update the Mac app first, then the TV.** A new Mac still works with an older receiver, but the TV only gets this protection once it runs 0.6.0, and **Devices** flags a TV still on 0.5.x.

**Receiver 0.6.1 (with Spritz 2.0.0-rc.19)** is a redesign of the TV app's screens plus fixes; the connection between Mac and TV is unchanged, so rc.19 and 0.6.1 each work with the other's previous version and the update order does not matter.

**Receiver 0.7.0 (with Spritz 2.0.0-rc.21)** is a new TV app in most of what you see: a home screen with the films played on that TV, a new player with a panel each for subtitles, audio, episodes and settings, subtitle size, colours and timing from the remote, and a clear answer to everything you ask of the Mac. The connection between Mac and TV still works with the other's previous version, but most of the new TV features need rc.21 on the Mac too, so **update both**. **Devices** flags a TV that is still on 0.6.x.

**Receiver 0.8.0 (with Spritz 2.0.0-rc.22)** looks the same as 0.7.0. It closes two holes through which a device on your home network could take over a paired TV or command it, so **install it on every TV**. The connection between Mac and TV is unchanged, so rc.22 and 0.8.0 should each work with the other's previous version. None of this has been tried on a TV yet. **Devices** flags a TV that is still on 0.7.x.

**Receiver 0.9.0 (with Spritz 2.0.0-rc.23)** has a new home screen: the frame where you stopped fills the screen behind the film's name, and Up next, "can't play" and Settings follow the same layout. It needs Spritz 2.0.0-rc.23 on the Mac for the picture and for Try again; with an older Mac it works as 0.8.0 did, in the new look. Tried on the 55NANO80T6A with the remote's keys; not yet with the Magic Remote pointer.
