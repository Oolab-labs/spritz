# Security

## Reporting a problem

Please report security problems privately, not in a public issue:
**[Report a vulnerability](https://github.com/Oolab-labs/spritz/security/advisories/new)** (you need a GitHub account).
If that page is not available, open an ordinary issue that says only that you have a security report, with no details, and
we will arrange a private way to send it.

Say what someone could do with it, how to make it happen, and which version of Spritz and of the TV app you used. A small
test file or script helps. Please leave out other people's data.

Spritz is maintained by one person in their spare time, so there is no promised response time and no bounty. Please allow
time for a fix to reach people before you publish; if you would like credit in the release notes, say so.

## Which versions get fixes

Only the newest [release](https://github.com/Oolab-labs/spritz/releases). Spritz does not update itself: use
**Help → Check for Updates…**. Spritz Receiver, the TV app, is updated separately, so a fix in it reaches a TV only when the
new version is installed there.

## What counts

Spritz opens files and links from strangers, and talks to other devices on your network. Reports about these matter most:

- a video, subtitle, playlist, torrent or link that makes Spritz run something, or read or write files it should not;
- a device on the same network reading files that were not being cast, or controlling Spritz or a paired TV;
- getting round the pairing between a Mac and Spritz Receiver;
- Spritz sending something about you or your files that the [privacy page](./docs/privacy.md) does not mention.

Problems in mpv, FFmpeg, Electron, yt-dlp or WebTorrent themselves are best reported to those projects. Do tell us if Spritz
ships an affected version or makes the problem worse.

That builds are not notarized by Apple is known, and is described in the README.
