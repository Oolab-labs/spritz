# User guide

- [Play something](#play-something)
- [Send it to a TV](#send-it-to-a-tv)
- [Subtitles](#subtitles)
- [Links, playlists and torrents](#links-playlists-and-torrents)
- [Carry on where you were](#carry-on-where-you-were)
- [Settings](#settings)
- [Keyboard shortcuts](#keyboard-shortcuts)

If something does not work, see [Troubleshooting](troubleshooting.md).

## Play something

Drag a file onto the window, or right-click it in Finder and choose **Open With → Spritz**. It starts at once. There is no
library to import, and nothing is uploaded.

## Send it to a TV

1. Put your Mac and the TV on the **same network**.
2. Open a film and wait until it plays on the Mac. If **Resume from…** shows and you want to carry on from there, press it now, before you pick the TV.
3. Press the **cast button** in the player controls, and give Spritz a moment to find your TV.
4. Pick a row.

The menu is one list. The same TV can be in it several times, once for each way of reaching it: the small text under its name
says which.

### Which row do I pick?

| You have | Pick |
|---|---|
| A 4K or HDR film | The one with **DLNA · original** under the TV's name |
| A film with Dolby Vision that the TV refuses over DLNA | **Google Cast**, but see below |
| Image-based subtitles, as on most Blu-ray copies | **Google Cast**, but see below |
| An Apple TV | **AirPlay** |
| An LG TV with the [Spritz TV app](lg-tv-app.md) | The one with **Spritz Receiver** under the TV's name |
| None of these, or you are not sure | The first one with your TV's name |

If more than one line fits, use the first.

While the [Spritz TV app](lg-tv-app.md) is open on a TV, that TV comes first in the list; when the app is closed, its row is dimmed and says
*offline*. **AirPlay** is one row and opens the Mac's own list of devices.

**A 4K film stored on your Mac goes over DLNA first if the TV offers it**, even when you pick Google Cast, because that keeps the full
picture. If the TV refuses it or you miss the subtitles, pick **Google Cast** again: the second time, Spritz uses it. In 2.0.0-rc.21 and
older the second pick goes over DLNA too. There, use the TV's own subtitle menu, or try **AirPlay**, which plays in 1080p without HDR and
without image-based subtitles.

### Which way is which

| Way | Works with | Picture |
|---|---|---|
| **DLNA** | Many smart TVs from LG, Samsung, Sony, Vizio, TCL and Philips | The original film, unchanged. Best for 4K and HDR |
| **Google Cast** | Chromecast, and TVs with it built in, such as Google TV, Android TV and many LG TVs | Up to 4K and HDR if the TV can; converted if it cannot |
| **AirPlay** | Apple TV, and TVs with AirPlay | Up to 1080p, without HDR |
| **Spritz Receiver** | LG TVs with the [Spritz TV app](lg-tv-app.md) | The original where the TV can play it; converted if it cannot |

In more detail:

- **DLNA** sends HEVC, HDR10, HDR10+ and Dolby Vision as they are. Whether Dolby Vision plays is up to the TV.
- **Google Cast** sends 4K HEVC with HDR10 to TVs that can take it, and H.264 to older 1080p devices. Dolby Vision films play as HDR10.
  Speakers without a screen are not listed.
- **AirPlay** sends 1080p H.264. HDR and Dolby Vision are converted to normal colours. AC3 and E-AC3 surround sound passes through.

### Changing the audio or subtitles while casting

| Route | From the Mac | From the TV remote |
|---|---|---|
| Spritz Receiver | yes | yes |
| AirPlay 2 | yes | not applicable |
| Google Cast | yes (re-casts) | not applicable |
| DLNA | no: the TV plays the original file, so use its remote | yes (the TV's own menus) |

## Subtitles

Embedded and external subtitles are picked up automatically, including sidecar files
next to the video (`Movie.en.srt`, a `Subs/` folder). **Add Subtitle…** in the subtitles menu
adds one by hand. For a file on your Mac, **Download Subtitles (OpenSubtitles)** in the same menu
looks for a match, in English only.

On a TV, styled subtitles are shown as plain text. The exception is subtitles inside the film on
DLNA, where the TV reads the original file itself. Image-based subtitles (PGS, VOBSUB) are burned into the picture when you
pick one on **Google Cast**; AirPlay and Spritz Receiver do not offer them, and on DLNA it is up to
the TV.

## Links, playlists and torrents

**Open URL** (⌘U) takes a direct media link (`.m3u8` streams included), a page that `yt-dlp` can read, or a magnet or
`.torrent` link. `.m3u` and `.pls` playlists open from a file on your Mac, not from a web address.

A torrent plays while it downloads, starting with the part you are watching. The status line shows how much has arrived and
roughly how long it will last. Spritz warns you when the file will not fit on your disk, and stops downloading when less than
1 GiB is free.

Spritz registers itself for magnet links each time it starts, so clicking one in your browser opens it in Spritz.

Spritz has no search and no list of things to watch. It opens what you give it. See
[Acceptable use](../README.md#acceptable-use).

## Carry on where you were

Spritz remembers where you stopped. It also remembers the audio and subtitle language you picked, for everything in the same folder
or the same season torrent; for links and single-film torrents it does not. Unfinished films are under
**Continue Watching** on the home screen.

A film counts as finished once its credits start. For a series, a **Next episode** button comes up at that point; press it, or
let the credits run and the next episode follows. When Spritz can't find the credits, the button comes up for about the last minute
([more](known-problems.md#finishing-a-film-or-an-episode)). After three episodes in a row have started by themselves, with no key pressed for 90 minutes, Spritz
asks whether you are still watching.

## Settings

**View → Settings…** (⌘,)

| Setting | What it does |
|---|---|
| Motion interpolation | Smooths judder in pans. Works the graphics chip harder; off to begin with |
| Anime4K upscaling | Sharpens low-resolution anime as it plays |
| Subtitle size, Subtitle background | How subtitles look on the Mac |
| Skip sponsors (YouTube) | Skips sponsored and similar parts, using [SponsorBlock](privacy.md) |
| Only torrent over VPN | Refuses to open a torrent without a VPN. [How far it goes](privacy.md#only-torrent-over-vpn) |
| Ask "Still watching?" | After three episodes in a row have started by themselves, with no key pressed for 90 minutes, waits before playing the next one |
| Get the next episode ready | Fetches the first minute of the next episode in a season torrent; off to begin with |
| Continue watching on the TV | The Spritz TV app lists the last films and shows played on that TV, up to eight; when off, only the last one |
| With a picture of where you stopped | Under the setting above. The Spritz TV app's home screen shows the frame where you stopped, full screen, behind its list. Needs Spritz Receiver 0.9.0 or newer; when off, the home screen stays plain |
| Get ready for Resume on the TV | Starts fetching a season torrent, opened from a magnet link, as soon as the TV offers to resume it; off to begin with |
| TV addresses (manual) | For a TV that never shows up: type its IP address. Separate several with commas |

## Keyboard shortcuts

| Key | What it does |
|---|---|
| `Space` | Play or pause |
| `←` `→` | Back or forward 10 seconds |
| `↑` `↓` | Volume |
| `M` | Mute |
| `F` | Full screen |
| `Return` | Next episode, while its button shows |
| `V` | Subtitles on or off |
| `[` `]` | Subtitles 0.1 seconds earlier or later; `\` puts them back |
| `PgUp` `PgDn` | Next or previous chapter |
| `,` `.` | One frame back or forward |
| `I` | Details of the film being played |
| `Ctrl+0` to `Ctrl+3` | Anime4K off, or mode A, B or C |
| `Ctrl+D` | Diagnostics, useful in a bug report |
| `⌘O` `⌘U` | Open a file, open a link |
| `⌘.` | Stop |
| `⇧⌘T` `⇧⌘M` | Float on top, mini player |

`Return` and the subtitle, chapter, frame and Anime4K keys work while the film plays on the Mac, not while you cast.
