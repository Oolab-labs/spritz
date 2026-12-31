# Status & known problems

**Spritz is a release candidate, built and tested by one person on one Mac and one TV.** It works day to day, but expect rough edges. These are the known problems, stated plainly.

## Found while testing rc.22

- **After a pause on Google Cast, Play on the TV's remote can go wrong.** In one of five tries the TV dropped the film and asked for it again; it waited about 45 seconds before carrying on, and the place Spritz showed and saved was about a minute too far on. The other four carried on from the pause. Play on the Mac has not shown this.
- **Spritz Receiver changes Dolby sound to AAC.** A film's Dolby 5.1 (AC-3 or E-AC-3) reaches the TV as AAC 5.1, although the TV can play Dolby. DLNA sends the sound as it is.
- **On Windows, Spritz can stay running after its window is closed** (seen twice on the test machine). An update or an uninstall can then say Spritz is still running: end it in Task Manager and try again.

## Found while testing rc.21

Each is explained in full in the [release notes of rc.21](https://github.com/Oolab-labs/spritz/releases/tag/v2.0.0-rc.21).

- **Pick a TV only once the new film plays on the Mac.** On Google Cast, DLNA and AirPlay, a TV picked while a film is still opening can get the film that was open before.
- **An episode you had already begun starts at 0:00** when the show moves on to it on Google Cast, DLNA or AirPlay, and the place you had is overwritten.
- **When *Resume from…* shows, press Resume before picking a TV.** Otherwise Google Cast, DLNA and AirPlay start where the Mac is, and your saved place is replaced.
- **A film that is playing when you open a torrent goes on playing** under the new film's name until the torrent is ready.
- **A Spritz TV picked after a film went to another screen** can say the film is coming, and not get it. Press Stop, open the film again, and pick the TV once it plays on the Mac.
- **Spritz TV app: *Can't play · Format error* can mean the Mac stopped answering**, not that the file is bad.
- **Spritz TV app: press Back briefly.** Holding it stops the film and closes the app.
- **Spritz TV app: an audio language picked during a film is not always kept** for the next one.
- **A `.mkv` file playing on the Spritz TV app does not move to AirPlay.** Stop it on the TV first.

## Mac app

- **Audio-device crash (worked around since rc.4).** libmpv 0.41.0's CoreAudio output has a bug: when it fails to start (it does on some outputs, e.g. Bluetooth headphones such as the Sony WH-1000XM5, where it logs `unable to set the input channel layout… -50`; standalone mpv fails the same way there), it leaves a device-change listener pointing at freed memory, and the next time macOS adds or removes an audio device (headphones connecting, a display's audio coming or going) the app crashes. Earlier builds, including the original alpha, have this. rc.4 and later start mpv's **AVFoundation** output first and keeps CoreAudio only as a fallback, which avoids the broken start-up. It was verified by creating and removing a CoreAudio device while the app played (the old build crashed every time; rc.4 survived repeated device changes), not just by reading code. The libmpv build itself is still 0.41.0, so if AVFoundation could not start and CoreAudio had to be used, the old exposure would return. mpv's error lines are kept in `~/Library/Application Support/Spritz/mpv.log`; attach it to any crash report.
- **Not notarized.** See [Install](../README.md#install) for opening it past Gatekeeper. Don't redistribute builds as if they were Apple-verified.
- **YouTube and other `yt-dlp` sites:** the bundled `yt-dlp` has no JavaScript runtime, so some YouTube formats may be missing.
- **Google Cast to the LG NANO80T6A works as of rc.11** (it did not connect before: a crash on films with subtitles, plus the TV stalling on the live stream). A local file the TV can read is sent as it is and seeks normally. A film Spritz converts on the way re-casts from the nearest keyframe when you seek, which can rewind a few seconds; so does changing the audio track or picking an image-based subtitle. Other Chromecasts were not tested.
- **Bundled `ffmpeg` is a GPL build** (see [License](../README.md#license)).

## Not yet verified

These have not passed a hardware test, so treat them as unproven:

- Playback from a **cold, very large remux** (a long delay before the first frame is expected).
- **A video freeze that needed a TV reboot** (HDMI) was seen once during development and is not understood.
- That picture, sound and subtitles stay **aligned by eye** over a full film. Automated checks read the TV's own player state; they cannot see or hear.
- The **first-launch steps** in the README, on a Mac that has never run Spritz. (A fresh profile and the steps for a quarantined download were checked for rc.19, but on a Mac that had run Spritz before.)
- **AirPlay** reported "Cannot Decode" once, the first time it was started partway through a film; starting it again worked. Not understood.
- **DLNA seeking inside a torrent on a busy public swarm.** It was tested against a single local source at 1 and 5 MB/s.

## Finishing a film or an episode

- **A film counts as finished once its credits start.** Your Mac works that out from the file itself (its subtitle timing, then the first cut to black), once the whole file is there; nothing is sent anywhere. When it can't tell, for example without subtitles or on a network drive, the last tenth counts instead, at most 5 minutes.
- **A *Next episode* button comes up when the credits start** (*Play next* when the next film is in your queue). In the Spritz TV app it is on the TV: press OK. Everywhere else it is on the Mac, beside *Stop* while you cast. Nothing starts by itself before Up Next at the very end. When the credits can't be found, the button comes up for about the last minute, or the last tenth of anything shorter than ten minutes.

## Casting

- **On Google Cast, AirPlay and DLNA, Up Next and *Still watching?* show on the Mac only.** On the Spritz TV app they show on both. Keys pressed on the TV remote count as activity for *Still watching?* in the Spritz TV app only.
- **When casting starts or AirPlay hands over**, the TV can start a few seconds before where you were.
- **AirPlay, resuming a torrent partway through:** the TV waits while Spritz prepares the film from the beginning up to your place (about a minute at 5 MB/s), and it can then start about 25 seconds early. Local files are not affected.
- **Spritz TV app, resuming a torrent with nothing downloaded yet:** Resume takes about half a minute (*Get ready for Resume* helps only with a season torrent opened from a magnet link), and positions and subtitles can be a few seconds early for that film if its start couldn't be found in time.
- **Google Cast:** the LG sometimes closes Spritz's Cast connection mid-film. Spritz reconnects, which can restart the picture once or twice at the same spot.
- **Holding an arrow key on the TV remote** skips 30 seconds at once and adds the rest in one jump when you let go. On a busy TV it can jump once or twice more on the way.
- **A torrent that stops downloading during a Google Cast cast** leaves the TV waiting with no message; Spritz does not say it is waiting for data. (The Spritz TV app shows a waiting card since receiver 0.7.0.)
- **DLNA, torrents: pressing Home on the TV** leaves the Mac on *casting*. Press Stop on the Mac. (For local files the film comes back to the Mac.)
- **A subtitle file added while a film is on AirPlay** is not offered on the TV; subtitles inside the film are. Add the file before you start AirPlay.
- **A Mac on Wi-Fi and Ethernet at once** can hand a TV an address it cannot reach. Use one connection.
- **A season pack larger than your free disk space** can stop partway: episodes already watched stay on disk until you close the torrent.

## AirPlay Stop

- After you stop an AirPlay cast, the TV stays on its AirPlay screen until you quit Spritz or leave AirPlay with the TV's remote. macOS ends the playback but keeps the connection to the TV. The film comes back to the Mac paused where the TV was, with a note saying so; press Space or Play to carry on. This is the same for every kind of TV when a cast ends.

## 4K / HDR casting

- **DLNA is the reliable 4K path** — the original file is streamed untouched and the TV decodes it natively (4K HEVC / HDR10 / HDR10+).
- **Chromecast** does native 4K HEVC + HDR10 on capable TVs.
- **AirPlay is 1080p H.264 / SDR only** — 4K/HDR is converted down. HDR is now properly tone-mapped rather than simply flattened (the bundled ffmpeg is built with `zscale`/`tonemap`), but DLNA remains the better route for 4K HDR because it re-encodes nothing at all.
- **Dolby Vision:** DLNA sends the Dolby Vision layer untouched, and some strict DLNA TVs reject such files ("file cannot be recognized"); use Google Cast for those, which plays the HDR10 base layer. In 2.0.0-rc.21 and older, a 4K file on your Mac goes over DLNA even then, if the TV offers it, so for that only AirPlay is left; later versions use Google Cast once DLNA has been tried. AirPlay converts Dolby Vision to SDR.

## Audio and subtitle switching

Tested on an LG NANO80T6A with local 1080p and 4K files and a streaming torrent, from the Mac and, where the route allows it, from the TV:

| Route | From the Mac | From the TV remote |
|---|---|---|
| Spritz Receiver | yes | yes |
| AirPlay 2 | yes | not applicable |
| Google Cast | yes (re-casts) | not applicable |
| DLNA | no: the TV plays the original file, so use its remote | yes (the TV's own menus) |

On a torrent that is still downloading, subtitles, seeks and track changes only reach what has downloaded so far, and AirPlay takes about 40 seconds to become ready on a slow torrent. Since rc.21 a DLNA TV can also seek inside a torrent that is still downloading; if a TV has trouble with that, quit Spritz and start it from Terminal with `SPRITZ_TORRENT_SEEK=0 /Applications/Spritz.app/Contents/MacOS/Spritz` to turn it off for that session.

## Subtitles

Embedded text subtitles and external SRT work well. Image-based subtitles (PGS/VOBSUB) can be burned into the picture on Google Cast only, and that path is newer and less exercised than the rest. Styled ASS loses its styling on a TV, except when it is inside a film sent by DLNA. The subtitle toggle can still drop on some cast sessions, and OpenSubtitles lookup is best-effort.

## Torrent streaming

Usually starts fine but can occasionally need a retry; 4K-over-torrent at marginal bandwidth will rebuffer.
- **Private torrents (since rc.21):** a `.torrent` file flagged private is announced only to the trackers inside it; Spritz's own list of public trackers, the DHT and peer exchange are left out. A **magnet link** carries no private flag, so Spritz cannot tell until the torrent's details arrive, and by then it has also asked its public trackers. Open private torrents from their `.torrent` file. Local network discovery (LSD) stays on for all torrents; it does not leave your network.
- **Old download folders:** Spritz clears away what a crash left behind, but not folders made by versions that did not mark them as theirs.
