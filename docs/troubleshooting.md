# Troubleshooting

## macOS won't open Spritz

Spritz is not notarized by Apple, so macOS blocks the first launch. [Install](../README.md#install) shows two ways past it.

## No TV shows up

**Looking for an Apple TV, or using AirPlay?** Those are not listed by name. Press the cast button, click **AirPlay**, and pick the TV in
the list the Mac opens. For any other TV:

1. Check that the Mac and the TV are on the same network. A guest network does not count.
2. Turn the TV on. Many TVs stop answering when they sleep.
3. Open **System Settings → Privacy & Security → Local Network** and check that Spritz is on. If it already is, turn it off and
   on, then quit Spritz (⌘Q) and open it again. This often happens after an update.
4. Press **Retry discovery**, on the home screen or in the cast menu.
5. Still nothing? Give Spritz the TV's address. On the TV, open its settings and look under Network for the **IP address**: four
   numbers such as `192.168.1.20`. On the Mac, type it at **View → Settings… → TV addresses (manual)**. This helps with Google Cast
   and DLNA. If the TV disappears again another day, look the number up again: it can change.

If your Mac uses Wi-Fi and a network cable at the same time, turn one off: Spritz can give the TV the wrong address.

A TV with the Spritz TV app can be picked only while that app is open on the TV, and after you have
[paired it](lg-tv-app.md#pair-it-with-your-mac); until then a paired TV is dimmed and says *offline*. If the TV says it can't find
Spritz, see [If the TV can't find your Mac](lg-tv-app.md#if-the-tv-cant-find-your-mac).

## The wrong film plays, or it starts at the wrong place

Wait until the new film plays on the Mac before you pick a TV. If Spritz shows **Resume from…**, press **Resume** first. These
are [known problems](known-problems.md).

## The TV refuses the film

- **"File cannot be recognized" on DLNA:** the film may have Dolby Vision, which some TVs reject. Pick **Google Cast**. If a
  4K file on your Mac goes over DLNA even so, pick Google Cast once more. In 2.0.0-rc.21 and older that does not help: try **AirPlay**
  (1080p).
- **"Cannot Decode" on AirPlay:** try again. It has happened once, and starting again worked.
- **"Can't play · Format error" in the Spritz TV app:** the Mac may have stopped answering. Check that it is awake, then start
  the film again.
- Otherwise try another row for the same TV.

## It stops to load

Films in 4K need a fast connection to the TV: use a cable if you can. A torrent can only play as fast as it downloads.

## Subtitles are missing or plain

- Image-based subtitles reach a TV on **Google Cast**, not on AirPlay or the Spritz TV app. On DLNA, which 4K files on your Mac use,
  look in the TV's own subtitle menu.
- Styled subtitles are shown as plain text on a TV, unless they are inside the film and you use DLNA.
- For AirPlay, add a subtitle file before you start casting.

## The TV stays on the AirPlay screen after Stop

Leave it with the TV's remote, or quit Spritz.

## The LG TV app is gone from the TV

LG removes developer apps when the Developer Mode session runs out.
[Install it again](lg-tv-app.md#install-it), and extend the session in the Developer Mode app from time to time.

## Report a problem

[Open an issue](https://github.com/Oolab-labs/spritz/issues/new) with your TV's model, the row you picked, what you did and
what happened. For a crash, add the newest Spritz report from **Help → Show Crash Reports in Finder**, and `mpv.log` from
**Help → Show Logs in Finder** if there is one; look through them first, because they can name films you played. Report security problems [privately](../SECURITY.md).
