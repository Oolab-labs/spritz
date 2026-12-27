# Spritz

A video player for the Mac (Electron, with libmpv drawing the film) that sends films to TVs over AirPlay, Google Cast,
DLNA and Spritz Receiver, its own app for LG webOS TVs. `docs/building.md` says how to build and run it. `RECEIVER-ARCH.md` is a
dated design record of the TV app: good for the reasons, but the message list and limits are in
`src/main/receiver-protocol.js`, and the code wins.

## Where things are

| Path | What it is |
|---|---|
| `src/main/` | The main process. `main.js` wires it together; `lanserver.js` serves films to TVs with ffmpeg; `cast.js`, `dlna.js` and `receiver-*.js` talk to the TVs; `torrent.js` streams torrents |
| `src/preload/`, `src/renderer/` | The window. It has no Node: everything goes through the preload bridge |
| `webos-receiver/` | The app that runs on the TV |
| `native/` | Three Mac addons: the mpv view, AirPlay, Now Playing |
| `test/`, `test/helpers/` | Node's own test runner, and stand-ins for mpv, the TVs and the browser |

## Commands

- `npm ci --ignore-scripts && npm rebuild node-datachannel`: enough to lint and test, as CI does.
- `npm run lint`: errors fail CI, warnings do not.
- `npm test`: the whole suite. One file: `node --test test/<name>.test.js`.
- `npm start`: runs the app. Needs a Mac with the addons built (`docs/building.md`, "Build & run from source").

## Things that catch people out

- **CI tests on macOS.** In a Linux container some tests fail for want of a network, a Mac or a full ffmpeg. Compare
  with `main` in the same place; do not call a failure "expected" without doing that.
- **Tests cut pieces out of the source by its text.** Moving or renaming a function or a comment can break a test far
  away with "is not defined" or "block not found". Fix the test's cut, not by putting the code back.
- **The engine that has the film matters.** On AirPlay, Google Cast and DLNA the TV's place is `lastRemoteAt`, not
  `st.currentTime`; Spritz Receiver does write its place to `st.currentTime`. Check each route, not only local playback.
- **What a film carries is untrusted:** file names, track titles, language tags, subtitles. So is what arrives from the
  local network.
- **A fix in `webos-receiver/` reaches nobody until the TV app is packaged and installed on the TV.**
- Never commit media, `bin/` or built addons.

## Before saying it works

Use the `verify` skill (`.claude/skills/verify/SKILL.md`). Passing tests do not show that a TV plays the film: say
plainly what was not tried on real hardware.
