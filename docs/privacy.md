# Privacy

There is no account and no telemetry, and your own files are never uploaded. When you cast, your Mac sends the film to
your TV over your own network, not through the internet.

## What Spritz contacts on the internet, and when

- **GitHub**, only when you choose **Help → Check for Updates…**. Nothing is checked or downloaded automatically.
- **The site you open a link to**, directly or through `yt-dlp`.
- **SponsorBlock** (sponsor.ajay.app), when you open a YouTube link: it is sent the video's ID and answers with the parts
  to skip. This is on by default. Turn it off with **Settings → Skip sponsors (YouTube)**.
- **OpenSubtitles**, only when you choose **Download Subtitles (OpenSubtitles)**: it is sent a fingerprint of the file, its
  size and its name.
- **For a torrent**, its trackers, a list of public trackers built into Spritz, any web address the torrent itself names as
  a source, and other people sharing it. While a torrent is open, Spritz also sends the parts it has to them, as any
  torrent app does. From the first torrent until you quit, Spritz also takes part in the DHT, the public network torrent
  apps use to find each other. A `.torrent` file marked private is announced only to its own trackers, not to the public
  ones or the DHT. With **Get ready for Resume on the TV** switched on (it is off to begin with), this can start before
  you open the torrent.
- **For a torrent, also your router**, which Spritz asks to open a port so that others can connect (UPnP and NAT-PMP). If the
  torrent names a web tracker (`wss`), **a Google or Twilio server** may be asked for your public address, so that browsers sharing the
  torrent can connect.

## Private torrents

A `.torrent` file marked private leaves out Spritz's own list of public trackers, the DHT and peer exchange. A **magnet
link** carries no such mark, so Spritz cannot tell until the torrent's details arrive, and by then it has also asked its
public trackers. Open private torrents from their `.torrent` file.

Local network discovery (LSD) stays on for all torrents; it does not leave your network.

## Only torrent over VPN

**Settings → Only torrent over VPN** refuses to open a torrent unless a VPN connection is up. It looks when the torrent
starts, not while it runs: if the VPN drops later, the torrent carries on. For protection the whole time, use the kill
switch in your VPN app.

## On your own network

While Spritz is open, it runs a small server so that TVs can fetch the film from your Mac. The torrent engine has its own,
which only your Mac can reach; it serves only the film being played, lists nothing, and refuses requests from web pages. TVs get the film
through an address with a secret in it.

## On your Mac

Continue Watching, your language choices and the places you reached are stored on your Mac and never sent over the internet. If you
use the Spritz TV app, your Mac also shows that TV the last films and shows played on it, with a picture from those that are files on your Mac, so anyone at the TV
can see them. Turn off **Settings → Continue watching on the TV** to show only the last one.

The log, `mpv.log`
(**Help → Show Logs in Finder**), stays on your Mac too. It can name films you played: look through it before you attach it to a bug report.
